import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { findParticipant, roomHasReport, isBlockedEitherWay, notifyRoomMembers } from '@/lib/chat';

type Ctx = { params: Promise<{ id: string }> };

async function loadRoom(roomId: number) {
  return prisma.chatRoom.findUnique({
    where: { id: roomId },
    include: {
      participants: {
        include: { partner: { select: { id: true, companyName: true, contactName: true } } },
      },
    },
  });
}

/** 메시지 목록: 기본은 최근 50개, ?after=<id>면 그 이후 새 메시지만 (폴링용) */
export async function GET(request: Request, ctx: Ctx) {
  try {
    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: '로그인이 필요합니다.' }, { status: 401 });
    }
    const roomId = parseInt((await ctx.params).id, 10);
    const room = await loadRoom(roomId);
    if (!room) {
      return NextResponse.json({ success: false, error: '채팅방을 찾을 수 없습니다.' }, { status: 404 });
    }

    const me = session.partnerId;
    const isParticipant = !!me && room.participants.some((p: { partnerId: number }) => p.partnerId === me);
    const adminAllowed =
      session.role === 'admin' && (room.type === 'task' || (await roomHasReport(roomId)));
    if (!isParticipant && !adminAllowed) {
      return NextResponse.json({ success: false, error: '이 채팅방에 접근할 수 없습니다.' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const after = parseInt(searchParams.get('after') || '', 10);

    let messages;
    if (Number.isFinite(after) && after > 0) {
      messages = await prisma.chatMessage.findMany({
        where: { roomId, id: { gt: after } },
        orderBy: { id: 'asc' },
        take: 100,
        include: { sender: { select: { companyName: true, contactName: true } } },
      });
    } else {
      const desc = await prisma.chatMessage.findMany({
        where: { roomId },
        orderBy: { id: 'desc' },
        take: 50,
        include: { sender: { select: { companyName: true, contactName: true } } },
      });
      messages = desc.reverse();
    }

    return NextResponse.json({
      success: true,
      room: {
        id: room.id,
        type: room.type,
        taskId: room.taskId,
        title: room.title,
        participants: room.participants.map(
          (p: { partner: { id: number; companyName: string; contactName: string | null } }) => p.partner
        ),
      },
      messages: messages.map((m: (typeof messages)[number]) => ({
        id: m.id,
        type: m.type,
        content: m.content,
        imageUrl: m.imageUrl,
        senderPartnerId: m.senderPartnerId,
        senderRole: m.senderRole,
        senderName:
          m.senderRole === 'admin'
            ? '관리자'
            : m.senderRole === 'system'
              ? '시스템'
              : m.sender?.companyName || '파트너',
        createdAt: m.createdAt,
      })),
    });
  } catch (error) {
    console.error('[chat] messages list error:', error);
    return NextResponse.json({ success: false, error: '메시지를 불러오지 못했습니다.' }, { status: 500 });
  }
}

/** 메시지 전송 (텍스트 또는 사진) */
export async function POST(request: Request, ctx: Ctx) {
  try {
    const session = await getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: '로그인이 필요합니다.' }, { status: 401 });
    }
    const roomId = parseInt((await ctx.params).id, 10);
    const room = await loadRoom(roomId);
    if (!room) {
      return NextResponse.json({ success: false, error: '채팅방을 찾을 수 없습니다.' }, { status: 404 });
    }

    const me = session.partnerId;
    const participant = me ? await findParticipant(roomId, me) : null;
    const adminTaskRoom = session.role === 'admin' && room.type === 'task';
    if (!participant && !adminTaskRoom) {
      return NextResponse.json({ success: false, error: '이 채팅방에 메시지를 보낼 수 없습니다.' }, { status: 403 });
    }

    // 1:1에서 차단 관계면 전송 불가
    if (room.type === 'dm' && me) {
      const other = room.participants.find((p: { partnerId: number }) => p.partnerId !== me);
      if (other && (await isBlockedEitherWay(me, other.partnerId))) {
        return NextResponse.json({ success: false, error: '차단 관계에서는 메시지를 보낼 수 없습니다.' }, { status: 403 });
      }
    }

    const body = await request.json().catch(() => ({}));
    const isImage = body.type === 'image';
    let content: string | null = null;
    let imageUrl: string | null = null;

    if (isImage) {
      imageUrl = String(body.imageUrl || '');
      if (!imageUrl.startsWith('data:image/') || imageUrl.length > 3_000_000) {
        return NextResponse.json({ success: false, error: '사진 형식이 올바르지 않거나 너무 큽니다.' }, { status: 400 });
      }
    } else {
      content = String(body.content || '').trim();
      if (!content) {
        return NextResponse.json({ success: false, error: '메시지를 입력해 주세요.' }, { status: 400 });
      }
      if (content.length > 2000) {
        return NextResponse.json({ success: false, error: '메시지는 2,000자까지 보낼 수 있습니다.' }, { status: 400 });
      }
    }

    const message = await prisma.chatMessage.create({
      data: {
        roomId,
        senderPartnerId: participant ? me : null,
        senderRole: participant ? 'partner' : 'admin',
        type: isImage ? 'image' : 'text',
        content,
        imageUrl,
      },
      include: { sender: { select: { companyName: true } } },
    });

    await prisma.chatRoom.update({ where: { id: roomId }, data: { updatedAt: new Date() } });

    const senderLabel = participant ? message.sender?.companyName || '파트너' : '관리자';
    await notifyRoomMembers(roomId, participant ? me : null, senderLabel, isImage ? '사진을 보냈습니다' : content || '');

    return NextResponse.json({
      success: true,
      message: {
        id: message.id,
        type: message.type,
        content: message.content,
        imageUrl: message.imageUrl,
        senderPartnerId: message.senderPartnerId,
        senderRole: message.senderRole,
        senderName: senderLabel,
        createdAt: message.createdAt,
      },
    });
  } catch (error) {
    console.error('[chat] message send error:', error);
    return NextResponse.json({ success: false, error: '메시지 전송에 실패했습니다.' }, { status: 500 });
  }
}
