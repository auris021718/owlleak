import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';

/** 새 대화 상대 목록 (활동 중 파트너 + 차단 상태) */
export async function GET(request: Request) {
  try {
    const session = await getSession(request);
    if (!session?.partnerId) {
      return NextResponse.json({ success: false, error: '파트너 로그인이 필요합니다.' }, { status: 401 });
    }
    const me = session.partnerId;

    const partners = await prisma.partner.findMany({
      where: { status: 'active', id: { not: me } },
      select: {
        id: true,
        companyName: true,
        contactName: true,
        specialty: true,
        region: true,
        rating: true,
        completedJobs: true,
      },
      orderBy: { companyName: 'asc' },
    });

    const myBlocks = await prisma.chatBlock.findMany({
      where: { blockerPartnerId: me },
      select: { blockedPartnerId: true },
    });
    const blockedByMe = new Set(myBlocks.map((b: { blockedPartnerId: number }) => b.blockedPartnerId));

    return NextResponse.json({
      success: true,
      partners: partners.map((p: (typeof partners)[number]) => ({
        ...p,
        blockedByMe: blockedByMe.has(p.id),
      })),
    });
  } catch (error) {
    console.error('[chat] partners error:', error);
    return NextResponse.json({ success: false, error: '파트너 목록을 불러오지 못했습니다.' }, { status: 500 });
  }
}
