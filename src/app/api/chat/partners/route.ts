import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/auth';

/** 새 대화 상대 목록 (등록된 전체 파트너 + 상태 + 차단 여부) */
export async function GET(request: Request) {
  try {
    const session = await getSession(request);
    if (!session?.partnerId) {
      return NextResponse.json({ success: false, error: '파트너 로그인이 필요합니다.' }, { status: 401 });
    }
    const me = session.partnerId;

    const partners = await prisma.partner.findMany({
      where: { id: { not: me } },
      select: {
        id: true,
        companyName: true,
        contactName: true,
        specialty: true,
        region: true,
        rating: true,
        completedJobs: true,
        status: true,
      },
      orderBy: { companyName: 'asc' },
    });

    // 활성 → 검토중 → 비활성 순으로 정렬 (같은 상태 안에서는 상호 가나다순 유지)
    const statusRank: Record<string, number> = { active: 0, pending: 1, inactive: 2 };
    partners.sort(
      (a: { status: string }, b: { status: string }) =>
        (statusRank[a.status] ?? 3) - (statusRank[b.status] ?? 3),
    );

    // 차단 목록 조회가 실패해도(예: ChatBlock 테이블 문제) 파트너 목록 자체는 반환한다
    let blockedByMe = new Set<number>();
    try {
      const myBlocks = await prisma.chatBlock.findMany({
        where: { blockerPartnerId: me },
        select: { blockedPartnerId: true },
      });
      blockedByMe = new Set(myBlocks.map((b: { blockedPartnerId: number }) => b.blockedPartnerId));
    } catch (blockError) {
      console.error('[chat] partners block lookup failed:', blockError);
    }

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
