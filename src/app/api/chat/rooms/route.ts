import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import {
  ensureTaskRoom,
  getOrCreateDmRoom,
  isBlockedEitherWay,
  countRoomUnread,
} from '@/lib/chat';

/** 내 채팅방 목록 (최근 활동순, 안 읽은 수 포함) */
export async function GET(request: Request) {
  try {
    const session = await getSession(request);
    if (!session?.partnerId) {
      return NextResponse.json({ success: false, error: '파트너 로그인이 필요합니다.' }, { status: 401 });
    }
    const me = session.partnerId;

    const myRooms = await prisma.chatParticipant.findMany({
      where: { partnerId: me },
      include: {
        room: {
          include: {
            participants: {
              include: {
                partner: {
                  select: { id: true, companyName: true, specialty: true, region: true },
                },
              },
            },
            messages: { orderBy: { createdAt: 'desc' }, take: 1 },
          },
        },
      },
    });

    const rooms = [];
    for (const entry of myRooms) {
      const room = entry.room;
      const others = room.participants
        .filter((p: { partnerId: number }) => p.partnerId !== me)
        .map((p: { partner: { id: number; companyName: string; specialty: string | null; region: string | null } }) => p.partner);
      const last = room.messages[0] || null;
      const unread = await countRoomUnread(room.id, me, entry.lastReadAt, entry.joinedAt);
      rooms.push({
        id: room.id,
        type: room.type,
        taskId: room.taskId,
        title: room.title,
        displayName:
          room.type === 'task'
            ? room.title || '작업방'
            : others.map((o: { companyName: string }) => o.companyName).join(', ') || '대화',
        others,
        lastMessage: last
          ? {
              content: last.type === 'image' ? '사진을 보냈습니다' : last.content,
              type: last.type,
              senderRole: last.senderRole,
              createdAt: last.createdAt,
            }
          : null,
        unread,
        lastActivityAt: last?.createdAt || room.createdAt,
      });
    }

    rooms.sort(
      (a, b) => new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime()
    );

    return NextResponse.json({ success: true, rooms });
  } catch (error) {
    console.error('[chat] rooms list error:', error);
    return NextResponse.json({ success: false, error: '채팅방 목록을 불러오지 못했습니다.' }, { status: 500 });
  }
}

/** 방 만들기: { partnerId } = 1:1, { taskId } = 작업방 */
export async function POST(request: Request) {
  try {
    const session = await getSession(request);
    if (!session?.partnerId && session?.role !== 'admin') {
      return NextResponse.json({ success: false, error: '로그인이 필요합니다.' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const me = session.partnerId;

    if (body.taskId) {
      const taskId = parseInt(String(body.taskId), 10);
      const task = await prisma.task.findUnique({
        where: { id: taskId },
        select: { partnerId: true, registeredByPartnerId: true },
      });
      if (!task) {
        return NextResponse.json({ success: false, error: '작업을 찾을 수 없습니다.' }, { status: 404 });
      }
      const allowed =
        session.role === 'admin' || task.partnerId === me || task.registeredByPartnerId === me;
      if (!allowed) {
        return NextResponse.json({ success: false, error: '이 작업에 접근할 수 없습니다.' }, { status: 403 });
      }
      const room = await ensureTaskRoom(taskId);
      return NextResponse.json({ success: true, roomId: room?.id });
    }

    if (!me) {
      return NextResponse.json({ success: false, error: '파트너 로그인이 필요합니다.' }, { status: 401 });
    }
    const otherId = parseInt(String(body.partnerId || ''), 10);
    if (!otherId || otherId === me) {
      return NextResponse.json({ success: false, error: '대화 상대가 올바르지 않습니다.' }, { status: 400 });
    }
    const other = await prisma.partner.findUnique({
      where: { id: otherId },
      select: { id: true, status: true },
    });
    if (!other || other.status !== 'active') {
      return NextResponse.json({ success: false, error: '활동 중인 파트너가 아닙니다.' }, { status: 404 });
    }
    if (await isBlockedEitherWay(me, otherId)) {
      return NextResponse.json(
        { success: false, error: '차단 관계에서는 대화를 시작할 수 없습니다.' },
        { status: 403 }
      );
    }
    const room = await getOrCreateDmRoom(me, otherId);
    return NextResponse.json({ success: true, roomId: room.id });
  } catch (error) {
    console.error('[chat] room create error:', error);
    return NextResponse.json({ success: false, error: '채팅방을 만들지 못했습니다.' }, { status: 500 });
  }
}
