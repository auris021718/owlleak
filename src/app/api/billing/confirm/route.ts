import { NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import prisma from '@/lib/prisma';
import { getJwtSecret } from '@/lib/auth';
import { getPartnerClassification } from '@/lib/partnerType';
import { getPaymentMode, issueBillingKey, chargeWithBillingKey, TossError } from '@/lib/toss';

/**
 * 토스 정기결제 확정 (실결제 모드 전용)
 * - 구독 페이지가 토스 결제창에서 카드 등록을 마치고 돌아오면 authKey/customerKey를 받아 호출한다.
 * - 서버가 빌링키를 발급하고 첫 달 요금을 실제 청한 뒤 구독을 활성화한다.
 * - 첫 청구에 실패하면 구독을 만들지 않고 실패 사유를 그대로 반환한다.
 */
export async function POST(request: Request) {
  try {
    if (getPaymentMode() !== 'real') {
      return NextResponse.json(
        { error: '실결제 모드가 아닙니다. PAYMENT_MODE=real 설정 후 이용해주세요.' },
        { status: 400 }
      );
    }

    const cookieHeader = request.headers.get('cookie') || '';
    const match = cookieHeader.match(/admin_session=([^;]+)/);
    const token = match ? match[1] : null;
    if (!token) {
      return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 });
    }

    const { payload } = await jwtVerify(token, getJwtSecret());
    const partnerId = payload.partnerId as number | null;
    if (!partnerId) {
      return NextResponse.json({ error: '파트너 계정만 구독 신청이 가능합니다.' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const authKey = String(body.authKey || '');
    const customerKey = String(body.customerKey || '');
    if (!authKey || !customerKey) {
      return NextResponse.json({ error: '카드 등록 인증 정보가 누락됐습니다.' }, { status: 400 });
    }

    const partner = await prisma.partner.findUnique({
      where: { id: partnerId },
      select: { specialty: true, companyName: true },
    });
    const classification = getPartnerClassification(partner?.specialty);
    const planPrice = classification.monthlyPrice;
    const planType = classification.planType;

    // 1. 빌링키 발급
    const issued = await issueBillingKey(authKey, customerKey);
    if (issued.customerKey !== customerKey) {
      return NextResponse.json({ error: '고객 키가 일치하지 않습니다.' }, { status: 400 });
    }

    // 2. 첫 달 청구 (실패 시 구독을 만들지 않는다)
    const orderId = `ORD_SUB_${Date.now()}_${partnerId}`;
    const charge = await chargeWithBillingKey({
      billingKey: issued.billingKey,
      customerKey,
      amount: planPrice,
      orderId,
      orderName: classification.planName,
    });

    // 3. 구독 활성화 + 결제 이력 기록
    const nextBillingDate = new Date();
    nextBillingDate.setMonth(nextBillingDate.getMonth() + 1);

    const subscription = await prisma.subscription.upsert({
      where: { partnerId },
      update: {
        status: 'active',
        planType,
        price: planPrice,
        billingKey: issued.billingKey,
        customerKey,
        currentPeriodStart: new Date(),
        currentPeriodEnd: nextBillingDate,
        canceledAt: null,
      },
      create: {
        partnerId,
        planType,
        status: 'active',
        price: planPrice,
        billingCycle: 'monthly',
        billingKey: issued.billingKey,
        customerKey,
        currentPeriodStart: new Date(),
        currentPeriodEnd: nextBillingDate,
      },
    });

    const payment = await prisma.paymentHistory.create({
      data: {
        subscriptionId: subscription.id,
        amount: planPrice,
        orderId: charge.orderId,
        paymentKey: charge.paymentKey,
        status: 'SUCCESS',
        receiptUrl: charge.receiptUrl,
        paidAt: new Date(),
      },
    });

    return NextResponse.json({
      success: true,
      message: `${classification.planName}(${planPrice.toLocaleString()}원)이 성공적으로 활성화되었습니다.`,
      classification,
      subscription,
      payment,
      card: { company: issued.cardCompany, number: issued.cardNumber, type: issued.cardType },
    });
  } catch (error) {
    if (error instanceof TossError) {
      console.error('Toss billing error:', error.code, error.message);
      return NextResponse.json(
        { error: `결제에 실패했습니다: ${error.message}`, code: error.code },
        { status: 402 }
      );
    }
    console.error('Subscription confirm error:', error);
    return NextResponse.json({ error: '구독 결제 처리 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
