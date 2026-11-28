import { NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import prisma from '@/lib/prisma';
import { getPartnerClassification } from '@/lib/partnerType';
import { getPaymentMode, isRealBillingKey } from '@/lib/toss';

export async function GET(request: Request) {
  try {
    const cookieHeader = request.headers.get('cookie') || '';
    const match = cookieHeader.match(/admin_session=([^;]+)/);
    const token = match ? match[1] : null;

    if (!token) {
      return NextResponse.json({ authenticated: false, subscription: null }, { status: 200 });
    }

    // [보안] fallback 시크릿 제거
    const { getJwtSecret } = await import('@/lib/auth');
    const jwtSecret = getJwtSecret();
    const { payload } = await jwtVerify(token, jwtSecret);
    const partnerId = payload.partnerId as number | null;
    const role = (payload.role as string) || 'partner';

    if (!partnerId && role !== 'admin') {
      return NextResponse.json({ authenticated: true, isMaster: false, subscription: null }, { status: 200 });
    }

    // If partnerId exists, fetch partner specialty, subscription & payment history
    if (partnerId) {
      const partner = await prisma.partner.findUnique({
        where: { id: partnerId },
        select: { specialty: true, companyName: true },
      });

      const classification = getPartnerClassification(partner?.specialty);

      const subscription = await prisma.subscription.findUnique({
        where: { partnerId },
        include: {
          payments: {
            orderBy: { paidAt: 'desc' },
            take: 10,
          },
        },
      });

      // [운영] 기간이 지난 active 구독은 past_due로 전환해 만료 후 이용을 막는다.
      // 단, 실제 빌링키가 있는 구독은 크론의 자동 청구가 먼저 시도돼야 하므로 여기서 전환하지 않는다.
      if (
        subscription &&
        subscription.status === 'active' &&
        subscription.currentPeriodEnd < new Date() &&
        !isRealBillingKey(subscription.billingKey)
      ) {
        await prisma.subscription.update({
          where: { id: subscription.id },
          data: { status: 'past_due' },
        });
        subscription.status = 'past_due';
      }

      // [정책] 해지했더라도 결제된 이용 기간 만료일까지는 구독 혜택이 유지된다 (환불 정책 제3조)
      const inPaidPeriod = !!subscription && subscription.currentPeriodEnd > new Date();
      const isSubscribed =
        subscription?.status === 'active' ||
        (subscription?.status === 'canceled' && inPaidPeriod);

      return NextResponse.json({
        authenticated: true,
        isMaster: isSubscribed,
        isSubscribed,
        classification,
        specialty: partner?.specialty || null,
        companyName: partner?.companyName || null,
        subscription,
        payment: {
          mode: getPaymentMode(),
          clientKey: process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY || null,
        },
      });
    }

    // If Admin, return overall subscription stats
    const activeSubscriptions = await prisma.subscription.findMany({
      where: { status: 'active' },
      select: { price: true, planType: true },
    });
    const totalSubscribers = activeSubscriptions.length;
    const totalMRR = activeSubscriptions.reduce((acc, sub) => acc + sub.price, 0);

    return NextResponse.json({
      authenticated: true,
      isAdmin: true,
      totalSubscribers,
      totalMRR,
    });
  } catch (error) {
    console.error('Billing status error:', error);
    return NextResponse.json({ error: '구독 정보 조회 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
