import prisma from '@/lib/prisma';

/**
 * 파트너 채팅 공용 로직
 * - 방 접근 권한은 ChatParticipant로만 판단한다 (관리자 예외: 작업방 상시, 1:1은 신고된 방만).
 * - 알림톡 연계는 추후 단계로 미뤄져 있다 (기획안 결정). 새 메시지 알림은 인앱 알림만 사용한다.
 */

export async function isBlockedEitherWay(a: number, b: number): Promise<boolean> {
  try {
    const block = await prisma.chatBlock.findFirst({
      where: {
        OR: [
          { blockerPartnerId: a, blockedPartnerId: b },
          { blockerPartnerId: b, blockedPartnerId: a },
        ],
      },
    });
    return !!block;
  } catch (error) {
    // 차단 테이블 조회가 실패해도 대화 시작 자체는 막지 않는다
    console.error('[chat] block check failed:', error);
    return false;
  }
}

/** 작업에 배정/등록 파트너가 정해지면 작업방을 열고 멤버를 맞춘다 (여러 번 호출해도 안전) */
export async function ensureTaskRoom(taskId: number) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: { id: true, title: true, partnerId: true, registeredByPartnerId: true },
  });
  if (!task) return null;

  const memberIds = Array.from(
    new Set([task.partnerId, task.registeredByPartnerId].filter((v): v is number => !!v))
  );

  let room = await prisma.chatRoom.findUnique({ where: { taskId } });
  if (!room) {
    room = await prisma.chatRoom.create({
      data: { type: 'task', taskId, title: task.title },
    });
    await prisma.chatMessage.create({
      data: {
        roomId: room.id,
        senderRole: 'system',
        type: 'system',
        content: '작업방이 열렸습니다. 현장 상황을 여기서 공유해 주세요.',
      },
    });
  }

  for (const pid of memberIds) {
    await prisma.chatParticipant.upsert({
      where: { roomId_partnerId: { roomId: room.id, partnerId: pid } },
      update: {},
      create: { roomId: room.id, partnerId: pid },
    });
  }
  return room;
}

/** 1:1 방을 찾거나 새로 만든다 */
export async function getOrCreateDmRoom(me: number, other: number) {
  const myRooms = await prisma.chatRoom.findMany({
    where: { type: 'dm', participants: { some: { partnerId: me } } },
    include: { participants: { select: { partnerId: true } } },
  });
  const found = myRooms.find(
    (r: { participants: { partnerId: number }[] }) =>
      r.participants.length === 2 && r.participants.some((p: { partnerId: number }) => p.partnerId === other)
  );
  if (found) return found;

  return prisma.chatRoom.create({
    data: {
      type: 'dm',
      participants: { create: [{ partnerId: me }, { partnerId: other }] },
    },
    include: { participants: { select: { partnerId: true } } },
  });
}

export async function findParticipant(roomId: number, partnerId: number) {
  return prisma.chatParticipant.findUnique({
    where: { roomId_partnerId: { roomId, partnerId } },
  });
}

/** 방에 신고가 접수됐는지 (관리자 1:1 열람 조건) */
export async function roomHasReport(roomId: number): Promise<boolean> {
  const report = await prisma.chatReport.findFirst({ where: { message: { roomId } } });
  return !!report;
}

/** 방의 다른 참여자(파트너)들에게 인앱 알림을 남긴다 */
export async function notifyRoomMembers(
  roomId: number,
  senderPartnerId: number | null,
  senderLabel: string,
  preview: string
) {
  try {
    const participants = await prisma.chatParticipant.findMany({
      where: { roomId, ...(senderPartnerId ? { partnerId: { not: senderPartnerId } } : {}) },
      include: { partner: { select: { userId: true, companyName: true } } },
    });
    const room = await prisma.chatRoom.findUnique({
      where: { id: roomId },
      select: { type: true, title: true },
    });
    const roomLabel = room?.type === 'task' ? `작업방 ${room.title || ''}`.trim() : '1:1 대화';
    for (const p of participants) {
      if (!p.partner.userId) continue;
      await prisma.notification.create({
        data: {
          userId: p.partner.userId,
          type: 'CHAT',
          title: `[채팅] ${senderLabel}`,
          message: `${roomLabel}: ${preview.slice(0, 80)}`,
        },
      });
    }
  } catch (e) {
    console.warn('Chat notification failed (optional):', e);
  }
}

/** 특정 방에서 내가 안 읽은 메시지 수 */
export async function countRoomUnread(
  roomId: number,
  partnerId: number,
  lastReadAt: Date | null,
  joinedAt: Date
): Promise<number> {
  return prisma.chatMessage.count({
    where: {
      roomId,
      createdAt: { gt: lastReadAt ?? joinedAt },
      OR: [{ senderPartnerId: { not: partnerId } }, { senderPartnerId: null }],
      NOT: { type: 'system' },
    },
  });
}

/** 내 전체 안 읽은 메시지 수 (메뉴 배지용) */
export async function countTotalUnread(partnerId: number): Promise<number> {
  const myRooms = await prisma.chatParticipant.findMany({
    where: { partnerId },
    select: { roomId: true, lastReadAt: true, joinedAt: true },
  });
  let total = 0;
  for (const r of myRooms) {
    total += await countRoomUnread(r.roomId, partnerId, r.lastReadAt, r.joinedAt);
  }
  return total;
}
