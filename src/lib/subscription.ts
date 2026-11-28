import prisma from '@/lib/prisma';
import { getPartnerClassification } from '@/lib/partnerType';
import { getPaymentMode, isRealBillingKey, chargeWithBillingKey } from '@/lib/toss';

/** 구독 기간 만료 여부 */
export function isSubscriptionExpired(currentPeriodEnd: Date): boolean {
  return currentPeriodEnd.getTime() < Date.now();
}

/**
 * 기간이 지난 active 구독을 past_due로 일괄 전환한다.
 * 실제 재결제(PG) 연동 전까지는 만료 시 past_due 상태로 관리해 무상 이용을 막는다.
 */
export async function sweepExpiredSubscriptions(): Promise<number> {
  const result = await prisma.subscription.updateMany({
    where: { status: 'active', currentPeriodEnd: { lt: new Date() } },
    data: { status: 'past_due' },
  });
  return result.count;
}

/**
 * 만료된 active 구독을 처리한다 (구독 크론 전용).
 * - 실결제 모드 + 실제 빌링키 보유: 토스로 자동 청구하고 성공하면 기간을 연장한다.
 * - 그 외(테스트 모드, 빌링키 없음, 청구 실패): past_due로 전환한다. 청구 실패는 FAILED 이력을 남긴다.
 */
export async function processDueSubscriptions(): Promise<{ charged: number; pastDue: number }> {
  const now = new Date();
  const due = await prisma.subscription.findMany({
    where: { status: 'active', currentPeriodEnd: { lt: now } },
    include: { partner: { select: { specialty: true } } },
  });

  let charged = 0;
  let pastDue = 0;

  for (const sub of due) {
    const canCharge =
      getPaymentMode() === 'real' && isRealBillingKey(sub.billingKey) && !!sub.customerKey;

    if (!canCharge) {
      await prisma.subscription.update({ where: { id: sub.id }, data: { status: 'past_due' } });
      pastDue++;
      continue;
    }

    const orderId = `ORD_SUB_${Date.now()}_${sub.partnerId}`;
    try {
      const charge = await chargeWithBillingKey({
        billingKey: sub.billingKey as string,
        customerKey: sub.customerKey as string,
        amount: sub.price,
        orderId,
        orderName: getPartnerClassification(sub.partner?.specialty).planName,
      });
      const nextEnd = new Date(sub.currentPeriodEnd);
      nextEnd.setMonth(nextEnd.getMonth() + 1);
      await prisma.paymentHistory.create({
        data: {
          subscriptionId: sub.id,
          amount: sub.price,
          orderId: charge.orderId,
          paymentKey: charge.paymentKey,
          status: 'SUCCESS',
          receiptUrl: charge.receiptUrl,
          paidAt: new Date(),
        },
      });
      await prisma.subscription.update({
        where: { id: sub.id },
        data: { currentPeriodStart: sub.currentPeriodEnd, currentPeriodEnd: nextEnd },
      });
      charged++;
    } catch (e) {
      console.error(`[billing] renewal charge failed for partner ${sub.partnerId}:`, e);
      await prisma.paymentHistory
        .create({
          data: { subscriptionId: sub.id, amount: sub.price, orderId, status: 'FAILED' },
        })
        .catch(() => {});
      await prisma.subscription.update({ where: { id: sub.id }, data: { status: 'past_due' } });
      pastDue++;
    }
  }

  return { charged, pastDue };
}
