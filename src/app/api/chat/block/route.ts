import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';

/** 파트너 차단/해제 { partnerId, block } */
export async function POST(request: Request) {
  try {
    const session = await getSession(request);
    if (!session?.partnerId) {
      return NextResponse.json({ success: false, error: '파트너 로그인이 필요합니다.' }, { status: 401 });
    }
    const me = session.partnerId;
    const body = await request.json().catch(() => ({}));
    const targetId = parseInt(String(body.partnerId || ''), 10);
    const block = body.block !== false;
    if (!targetId || targetId === me) {
      return NextResponse.json({ success: false, error: '대상이 올바르지 않습니다.' }, { status: 400 });
    }

    if (block) {
      await prisma.chatBlock.upsert({
        where: { blockerPartnerId_blockedPartnerId: { blockerPartnerId: me, blockedPartnerId: targetId } },
        update: {},
        create: { blockerPartnerId: me, blockedPartnerId: targetId },
      });
    } else {
      await prisma.chatBlock.deleteMany({
        where: { blockerPartnerId: me, blockedPartnerId: targetId },
      });
    }

    return NextResponse.json({ success: true, blocked: block });
  } catch (error) {
    console.error('[chat] block error:', error);
    return NextResponse.json({ success: false, error: '차단 처리에 실패했습니다.' }, { status: 500 });
  }
}
