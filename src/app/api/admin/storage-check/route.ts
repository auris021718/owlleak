import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth';
import {
  checkPhotoStorage,
  isStoragePath,
  getStorageUrl,
  getServiceKeyInfo,
} from '@/lib/storage';

// [진단] 관리자 전용: Storage 연결 상태와 사진-작업 연결 상태를 확인한다.
// 비밀값은 반환하지 않고, 사진 url은 형태(base64/storage/external)만 알려준다.
export async function GET(request: Request) {
  const session = await requireAdmin(request);
  if (!session) {
    return NextResponse.json(
      { success: false, error: '관리자 권한이 필요합니다.' },
      { status: 403 },
    );
  }

  const { searchParams } = new URL(request.url);
  const taskIdParam = searchParams.get('taskId');
  const taskId = taskIdParam ? parseInt(taskIdParam, 10) : NaN;

  const storage = await checkPhotoStorage();

  const kind = (url: string) =>
    url.startsWith('data:') ? 'base64' : isStoragePath(url) ? 'storage' : 'external';

  const latest = await prisma.taskPhoto.findMany({
    orderBy: { uploadedAt: 'desc' },
    take: 10,
    select: { id: true, taskId: true, title: true, url: true, uploadedAt: true },
  });

  // [진단] DB 연결 호스트·사용자명(비밀값 아님)과 Storage 대상·키 소속 프로젝트를 대조한다
  let dbHost: string | null = null;
  let dbUser: string | null = null;
  try {
    if (process.env.DATABASE_URL) {
      const parsed = new URL(process.env.DATABASE_URL);
      dbHost = parsed.hostname;
      dbUser = parsed.username;
    }
  } catch {
    dbHost = null;
    dbUser = null;
  }

  const result: Record<string, unknown> = {
    success: true,
    server: {
      dbHost,
      dbUser,
      storageUrl: getStorageUrl(),
      serviceKey: getServiceKeyInfo(),
    },
    storage,
    latestPhotos: latest.map(
      (p: { id: number; taskId: number; title: string | null; url: string; uploadedAt: Date }) => ({
      id: p.id,
      taskId: p.taskId,
      title: p.title,
      kind: kind(p.url),
      uploadedAt: p.uploadedAt,
    })),
  };

  if (!isNaN(taskId)) {
    const [task, viaWhere] = await Promise.all([
      prisma.task.findUnique({
        where: { id: taskId },
        select: { photos: { select: { id: true } } },
      }),
      prisma.taskPhoto.count({ where: { taskId } }),
    ]);
    result.taskCheck = {
      taskId,
      taskExists: !!task,
      photosViaTaskInclude: task ? task.photos.length : null,
      photosViaWhere: viaWhere,
    };
  }

  return NextResponse.json(result);
}
