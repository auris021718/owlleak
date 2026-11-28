/**
 * 토스페이먼츠 정기결제(빌링) 공용 모듈
 *
 * - PAYMENT_MODE=test (기본): 실제 청구 없이 시뮬레이션으로 처리한다 (기존 동작 유지).
 * - PAYMENT_MODE=real: 토스 빌링 API로 실제 청구한다. TOSS_SECRET_KEY가 없으면 실패로 반환한다.
 * - 흐름: 클라이언트 SDK가 카드 등록 인증(authKey)을 받아오면 서버가 빌링키로 교환하고,
 *   이후 매월 크론이 빌링키로 자동 청구한다.
 */

const TOSS_API_BASE = 'https://api.tosspayments.com';

export type PaymentMode = 'real' | 'test';

export function getPaymentMode(): PaymentMode {
  return process.env.PAYMENT_MODE === 'real' ? 'real' : 'test';
}

/** 실결제 모드에서 발급된 진짜 빌링키인지 (시뮬레이션 키는 bill_key_ 접두사) */
export function isRealBillingKey(billingKey: string | null | undefined): boolean {
  return !!billingKey && !billingKey.startsWith('bill_key_');
}

export class TossError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function requireSecretKey(): string {
  const secret = process.env.TOSS_SECRET_KEY;
  if (!secret) {
    throw new TossError('NOT_CONFIGURED', 'TOSS_SECRET_KEY 환경변수가 설정되지 않았습니다.');
  }
  return secret;
}

async function tossFetch(path: string, body: Record<string, unknown>): Promise<any> {
  const secret = requireSecretKey();
  const res = await fetch(`${TOSS_API_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${Buffer.from(`${secret}:`).toString('base64')}`,
    },
    body: JSON.stringify(body),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new TossError(
      String(data?.code || `HTTP_${res.status}`),
      String(data?.message || '토스페이먼츠 요청이 실패했습니다.')
    );
  }
  return data;
}

export interface IssuedBillingKey {
  billingKey: string;
  customerKey: string;
  cardCompany?: string;
  cardNumber?: string;
  cardType?: string;
}

/** 카드 등록 인증키(authKey)를 빌링키로 교환한다 */
export async function issueBillingKey(authKey: string, customerKey: string): Promise<IssuedBillingKey> {
  const data = await tossFetch('/v1/billing/authorizations/issue', { authKey, customerKey });
  return {
    billingKey: String(data.billingKey),
    customerKey: String(data.customerKey || customerKey),
    cardCompany: data.card?.company,
    cardNumber: data.card?.number,
    cardType: data.card?.cardType,
  };
}

export interface BillingChargeResult {
  paymentKey: string;
  orderId: string;
  receiptUrl: string | null;
  approvedAt: string | null;
}

/** 빌링키로 정기결제를 청구한다 */
export async function chargeWithBillingKey(input: {
  billingKey: string;
  customerKey: string;
  amount: number;
  orderId: string;
  orderName: string;
}): Promise<BillingChargeResult> {
  const data = await tossFetch(`/v1/billing/${encodeURIComponent(input.billingKey)}`, {
    customerKey: input.customerKey,
    amount: input.amount,
    orderId: input.orderId,
    orderName: input.orderName,
  });
  if (data.status !== 'DONE') {
    throw new TossError('NOT_DONE', `결제가 완료 상태가 아닙니다: ${data.status}`);
  }
  return {
    paymentKey: String(data.paymentKey),
    orderId: String(data.orderId || input.orderId),
    receiptUrl: data.receipt?.url || null,
    approvedAt: data.approvedAt || null,
  };
}
