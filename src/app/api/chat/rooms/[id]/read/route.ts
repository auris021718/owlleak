import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';

type Ctx = { params: Promise<{ id: string }> };

/** 읽음 처리 (내 lastReadAt 갱신) */
export async function POST(request: Request, ctx: Ctx) {
  try {
    const session = await getSession(request);
    if (!session?.partnerId) {
      return NextResponse.json({ success: false, error: '파트너 로그인이 필요합니다.' }, { status: 401 });
    }
    const roomId = parseInt((await ctx.params).id, 10);
    await prisma.chatParticipant.updateMany({
      where: { roomId, partnerId: session.partnerId },
      data: { lastReadAt: new Date() },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[chat] read error:', error);
    return NextResponse.json({ success: false, error: '읽음 처리에 실패했습니다.' }, { status: 500 });
  }
}
