import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';

function errDetail(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.slice(0, 300);
}

/** 채팅 데이터 단계별 진단 (파트너 세션 전용, 읽기 전용) */
export async function GET(request: Request) {
  const session = await getSession(request);
  if (!session?.partnerId) {
    return NextResponse.json({ success: false, error: '파트너 로그인이 필요합니다.' }, { status: 401 });
  }
  const me = session.partnerId;
  const steps: Record<string, { ok: boolean; detail: string }> = {};

  try {
    const rows = await prisma.partner.findMany({
      where: { id: { not: me } },
      select: { id: true, companyName: true, status: true },
    });
    steps.partnerList = { ok: true, detail: `rows=${rows.length}` };
  } catch (e) {
    steps.partnerList = { ok: false, detail: errDetail(e) };
  }

  try {
    const rows = await prisma.chatBlock.findMany({
      where: { blockerPartnerId: me },
      take: 1,
    });
    steps.chatBlock = { ok: true, detail: `rows=${rows.length}` };
  } catch (e) {
    steps.chatBlock = { ok: false, detail: errDetail(e) };
  }

  try {
    const count = await prisma.chatRoom.count();
    steps.chatRoom = { ok: true, detail: `count=${count}` };
  } catch (e) {
    steps.chatRoom = { ok: false, detail: errDetail(e) };
  }

  try {
    const count = await prisma.chatParticipant.count({ where: { partnerId: me } });
    steps.chatParticipant = { ok: true, detail: `count=${count}` };
  } catch (e) {
    steps.chatParticipant = { ok: false, detail: errDetail(e) };
  }

  return NextResponse.json({ success: true, me, steps });
}
