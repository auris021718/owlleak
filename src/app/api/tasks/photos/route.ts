import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession, canAccessTask } from '@/lib/auth';
import { uploadPhotoDataUrl, signPhotoUrls, deletePhotoObject } from '@/lib/storage';

export async function GET(request: Request) {
  try {
    // [보안] 로그인 세션 필수
    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: '인증이 필요합니다.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const taskId = searchParams.get('taskId');
    const phase = searchParams.get('phase');

    const where: any = {};
    if (taskId) {
      where.taskId = parseInt(taskId, 10);
    }
    if (phase) {
      where.phase = phase;
    }

    // [보안] 파트너는 본인 작업의 사진만 조회
    if (session.role !== 'admin') {
      if (!session.partnerId) {
        return NextResponse.json({ success: true, data: [] });
      }
      if (taskId) {
        if (!(await canAccessTask(session, parseInt(taskId, 10)))) {
          return NextResponse.json({ success: false, error: '접근 권한이 없습니다.' }, { status: 403 });
        }
      } else {
        where.task = { partnerId: session.partnerId };
      }
    }

    const photos = await prisma.taskPhoto.findMany({
      where,
      include: {
        task: {
          select: {
            id: true,
            title: true,
            customer: { select: { name: true } },
          },
        },
      },
      orderBy: { uploadedAt: 'desc' },
    });

    // [운영] Storage 경로는 권한 확인을 마친 이 응답에서만 서명 URL로 바꿔 내려준다
    return NextResponse.json({ success: true, data: await signPhotoUrls(photos) });
  } catch (error) {
    console.error('Failed to fetch photos:', error);
    return NextResponse.json({ success: false, error: '사진 목록을 불러오지 못했습니다.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    // [보안] 로그인 세션 필수
    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: '인증이 필요합니다.' }, { status: 401 });
    }

    const body = await request.json();
    const { taskId, url, title, caption, phase = 'during' } = body;

    if (!url) {
      return NextResponse.json({ success: false, error: '사진 URL은 필수입니다.' }, { status: 400 });
    }

    // [운영] taskId가 없으면 임의의 작업에 사진을 붙이던 기존 동작 제거 — 반드시 작업을 지정해야 한다
    const targetTaskId = taskId ? parseInt(String(taskId), 10) : null;
    if (!targetTaskId || isNaN(targetTaskId)) {
      return NextResponse.json({ success: false, error: '사진을 연결할 작업(taskId)이 필요합니다.' }, { status: 400 });
    }
    if (!(await canAccessTask(session, targetTaskId))) {
      return NextResponse.json({ success: false, error: '접근 권한이 없습니다.' }, { status: 403 });
    }

    // [운영] Storage가 켜져 있으면 파일을 버킷에 올리고 DB에는 경로만 저장한다.
    // 미설정이거나 업로드가 실패하면 기존처럼 base64를 그대로 저장해 등록이 깨지지 않게 한다.
    let storedUrl: string = url;
    if (typeof url === 'string' && url.startsWith('data:')) {
      const path = await uploadPhotoDataUrl(targetTaskId, url);
      if (path) storedUrl = path;
    }

    const photo = await prisma.taskPhoto.create({
      data: {
        taskId: targetTaskId,
        url: storedUrl,
        title: title || '현장 사진',
        caption,
        phase,
      },
    });

    const [signedPhoto] = await signPhotoUrls([photo]);
    return NextResponse.json({ success: true, data: signedPhoto });
  } catch (error) {
    console.error('Failed to create photo:', error);
    return NextResponse.json({ success: false, error: '사진 등록 중 오류가 발생했습니다.' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    // [보안] 로그인 세션 필수
    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: '인증이 필요합니다.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const idParam = searchParams.get('id');
    const photoId = idParam ? parseInt(idParam, 10) : NaN;
    if (isNaN(photoId)) {
      return NextResponse.json({ success: false, error: '삭제할 사진(id)이 필요합니다.' }, { status: 400 });
    }

    const photo = await prisma.taskPhoto.findUnique({
      where: { id: photoId },
      select: { id: true, taskId: true, url: true },
    });
    if (!photo) {
      return NextResponse.json({ success: false, error: '사진을 찾을 수 없습니다.' }, { status: 404 });
    }

    // [보안] 본인 작업의 사진만 삭제 가능 (관리자는 전체 가능)
    if (!(await canAccessTask(session, photo.taskId))) {
      return NextResponse.json({ success: false, error: '접근 권한이 없습니다.' }, { status: 403 });
    }

    // [운영] Storage에 올려둔 파일도 함께 지운다 (실패해도 DB 삭제는 진행)
    await deletePhotoObject(photo.url);

    await prisma.taskPhoto.delete({ where: { id: photoId } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to delete photo:', error);
    return NextResponse.json({ success: false, error: '사진 삭제 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
