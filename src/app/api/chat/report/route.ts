import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { findParticipant } from '@/lib/chat';

/** 메시지 신고 (같은 메시지를 중복 신고하면 한 번만 기록) */
export async function POST(request: Request) {
  try {
    const session = await getSession(request);
    if (!session?.partnerId) {
      return NextResponse.json({ success: false, error: '파트너 로그인이 필요합니다.' }, { status: 401 });
    }
    const me = session.partnerId;
    const body = await request.json().catch(() => ({}));
    const messageId = parseInt(String(body.messageId || ''), 10);
    const reason = body.reason ? String(body.reason).slice(0, 200) : null;
    if (!messageId) {
      return NextResponse.json({ success: false, error: '신고할 메시지가 올바르지 않습니다.' }, { status: 400 });
    }

    const message = await prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: { id: true, roomId: true, content: true, senderPartnerId: true },
    });
    if (!message) {
      return NextResponse.json({ success: false, error: '메시지를 찾을 수 없습니다.' }, { status: 404 });
    }
    if (!(await findParticipant(message.roomId, me))) {
      return NextResponse.json({ success: false, error: '이 대화의 참여자만 신고할 수 있습니다.' }, { status: 403 });
    }

    const existing = await prisma.chatReport.findFirst({
      where: { messageId, reporterPartnerId: me },
    });
    if (!existing) {
      await prisma.chatReport.create({
        data: { messageId, reporterPartnerId: me, reason },
      });
      // 관리자에게 인앱 알림
      const adminUser = await prisma.user.findFirst({ where: { role: 'admin' } });
      if (adminUser) {
        await prisma.notification.create({
          data: {
            userId: adminUser.id,
            type: 'CHAT_REPORT',
            title: '[채팅 신고] 메시지가 신고됐습니다',
            message: `방 ${message.roomId} / 메시지 ${messageId}: ${(message.content || '사진').slice(0, 80)}`,
          },
        });
      }
    }

    return NextResponse.json({ success: true, message: '신고가 접수됐습니다. 확인 후 조치하겠습니다.' });
  } catch (error) {
    console.error('[chat] report error:', error);
    return NextResponse.json({ success: false, error: '신고 접수에 실패했습니다.' }, { status: 500 });
  }
}
