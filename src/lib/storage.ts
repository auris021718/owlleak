import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// [운영] 현장 사진 파일 저장소 (Supabase Storage)
// - SUPABASE_SERVICE_ROLE_KEY가 설정된 경우에만 활성화된다.
// - 미설정이거나 업로드가 실패하면 기존 방식(DB에 base64 저장)으로 자동 폴백해
//   배포·설정 순서와 무관하게 사진 등록이 깨지지 않는다.
// - DB의 TaskPhoto.url에는 Storage 경로(예: task-12/1735....jpg)만 저장하고,
//   조회 응답에서는 권한 검사를 마친 서버가 단기 서명 URL로 바꿔 내려준다.
// - 기존 base64(data:)나 외부 URL(http...)은 그대로 통과시켜 호환을 유지한다.

const BUCKET = process.env.SUPABASE_PHOTO_BUCKET || 'task-photos';
const SIGNED_URL_TTL_SECONDS = 60 * 60; // 1시간

let adminClient: SupabaseClient | null = null;

// 서버가 실제로 바라보는 Storage 주소
export function getStorageUrl(): string {
  return (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    'https://qlutbgmcisnkzegyplfh.supabase.co'
  );
}

// [진단] 서비스 키의 소속 프로젝트(ref)와 역할만 해독해 돌려준다 (키 값 자체는 노출하지 않음)
export function getServiceKeyInfo(): {
  format: 'jwt' | 'sb' | 'none';
  ref?: string;
  role?: string;
} {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return { format: 'none' };
  if (!key.startsWith('eyJ')) return { format: 'sb' };
  try {
    const payload = JSON.parse(
      Buffer.from(key.split('.')[1], 'base64url').toString('utf8'),
    );
    return { format: 'jwt', ref: payload.ref, role: payload.role };
  } catch {
    return { format: 'jwt' };
  }
}

function getAdminClient(): SupabaseClient | null {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;
  if (!adminClient) {
    adminClient = createClient(getStorageUrl(), serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return adminClient;
}

export function isPhotoStorageEnabled(): boolean {
  return !!process.env.SUPABASE_SERVICE_ROLE_KEY;
}

// DB의 url 값이 Storage 경로인지 판별 (기존 base64/외부 URL과 구분)
export function isStoragePath(url: string): boolean {
  return (
    !!url &&
    !url.startsWith('data:') &&
    !url.startsWith('http://') &&
    !url.startsWith('https://')
  );
}

// base64 data URL을 Storage에 올리고 저장 경로를 돌려준다. 실패 시 null.
export async function uploadPhotoDataUrl(
  taskId: number,
  dataUrl: string,
): Promise<string | null> {
  const client = getAdminClient();
  if (!client) return null;

  const match = dataUrl.match(/^data:([^;]+);base64,([\s\S]+)$/);
  if (!match) return null;

  const contentType = match[1] || 'image/jpeg';
  const buffer = Buffer.from(match[2], 'base64');
  const ext = contentType.includes('png')
    ? 'png'
    : contentType.includes('webp')
      ? 'webp'
      : 'jpg';
  const path = `task-${taskId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;

  const { error } = await client.storage
    .from(BUCKET)
    .upload(path, buffer, { contentType, upsert: false });
  if (error) {
    console.error('Storage upload failed:', error.message);
    return null;
  }
  return path;
}

// 사진 목록의 Storage 경로를 서명 URL로 바꿔 돌려준다.
export async function signPhotoUrls<T extends { url: string }>(
  photos: T[],
): Promise<T[]> {
  const client = getAdminClient();
  if (!client || photos.length === 0) return photos;

  const paths = [...new Set(photos.map((p) => p.url).filter(isStoragePath))];
  if (paths.length === 0) return photos;

  const { data, error } = await client.storage
    .from(BUCKET)
    .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
  if (error || !data) {
    console.error('Failed to sign photo urls:', error?.message);
    return photos;
  }

  const signed = new Map<string, string>();
  for (const item of data) {
    if (item.signedUrl && item.path) signed.set(item.path, item.signedUrl);
  }
  return photos.map((p) =>
    isStoragePath(p.url) && signed.has(p.url)
      ? { ...p, url: signed.get(p.url) as string }
      : p,
  );
}

// 작업 객체(photos 포함)의 사진 URL을 서명 URL로 바꾼다.
export async function signTaskPhotos<T extends { photos?: { url: string }[] }>(
  task: T,
): Promise<T> {
  if (!task || !task.photos || task.photos.length === 0) return task;
  return { ...task, photos: await signPhotoUrls(task.photos) };
}

export async function signTasksPhotos<T extends { photos?: { url: string }[] }>(
  tasks: T[],
): Promise<T[]> {
  return Promise.all(tasks.map((t) => signTaskPhotos(t)));
}

// [진단] Storage 연결 상태 확인 (관리자 진단용) — 키 값 자체는 절대 반환하지 않는다
export async function checkPhotoStorage(): Promise<{
  enabled: boolean;
  bucket: string;
  ok: boolean;
  error?: string;
}> {
  const client = getAdminClient();
  if (!client) {
    return {
      enabled: false,
      bucket: BUCKET,
      ok: false,
      error: 'SUPABASE_SERVICE_ROLE_KEY 미설정',
    };
  }
  const { error } = await client.storage.getBucket(BUCKET);
  if (error) {
    return { enabled: true, bucket: BUCKET, ok: false, error: error.message };
  }
  return { enabled: true, bucket: BUCKET, ok: true };
}

// Storage에 있는 사진 파일 삭제 (실패해도 예외를 던지지 않는다)
export async function deletePhotoObject(path: string): Promise<void> {
  const client = getAdminClient();
  if (!client || !isStoragePath(path)) return;
  const { error } = await client.storage.from(BUCKET).remove([path]);
  if (error) {
    console.error('Storage object delete failed:', error.message);
  }
}
