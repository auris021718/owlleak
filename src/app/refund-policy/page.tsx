import Link from "next/link";

export const metadata = {
  title: "환불 정책 | 부엉이누수탐지랩",
  description: "부엉이누수탐지랩 파트너 정기구독 환불 정책",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-base font-bold text-white">{title}</h2>
      <div className="mt-3 space-y-2 text-sm leading-relaxed text-slate-300">{children}</div>
    </section>
  );
}

export default function RefundPolicyPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-200">
      <div className="mx-auto max-w-3xl px-6 py-12">
        <p className="text-xs font-bold uppercase tracking-wider text-amber-400">부엉이누수탐지랩</p>
        <h1 className="mt-2 text-3xl font-extrabold text-white">환불 정책</h1>
        <p className="mt-3 text-sm text-slate-400">
          본 정책은 부엉이누수탐지랩 파트너 정기구독의 결제 취소 및 환불 기준을 정합니다.
        </p>
        <p className="mt-1 text-xs text-slate-500">시행일: 2026년 11월 28일</p>

        <Section title="제1조 (적용 대상)">
          <p>
            본 정책은 Master 파트너 월 정기구독(월 99,000원), 협력사 월 정기구독(월 55,000원)을 포함한
            부엉이누수탐지랩의 모든 유료 정기구독에 적용됩니다.
          </p>
        </Section>

        <Section title="제2조 (전액 환불 — 청약철회)">
          <p>다음 조건을 모두 충족하면 결제 금액 전액을 환불합니다.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>결제일로부터 7일 이내에 환불을 신청한 경우</li>
            <li>구독 혜택을 이용한 이력이 없는 경우</li>
          </ul>
          <p className="text-slate-400">
            이용 이력이란 일감 배정 수락, AI 진단 및 리포트 발급, 배당 정산 등 유료 구독 기능의 사용을
            말합니다. 조건 충족 여부는 신청 접수 후 영업일 기준 1일 이내에 확인해 안내합니다.
          </p>
        </Section>

        <Section title="제3조 (중도 해지)">
          <ul className="list-disc space-y-1 pl-5">
            <li>구독은 언제든지 해지할 수 있으며, 해지 시 다음 결제일부터 자동결제가 중단됩니다.</li>
            <li>
              해지하더라도 이미 결제된 현재 이용 기간은 만료일까지 그대로 이용할 수 있습니다.
            </li>
            <li>
              이미 결제된 이용 기간의 요금은 제2조의 전액 환불 조건에 해당하지 않는 한 환불되지
              않습니다.
            </li>
          </ul>
        </Section>

        <Section title="제4조 (회사 귀책 시 일할 환불)">
          <p>
            서비스 중단, 중대한 장애 등 회사의 귀책 사유로 구독 서비스를 정상적으로 이용할 수 없었던
            기간이 있는 경우, 이용하지 못한 기간에 대해 다음 기준으로 일할 계산하여 환불합니다.
          </p>
          <p className="rounded-xl border border-slate-800 bg-slate-900 px-4 py-3 font-mono text-xs text-slate-200">
            환불 금액 = 결제 금액 × (미이용 일수 ÷ 결제 기간 일수)
          </p>
        </Section>

        <Section title="제5조 (결제 오류 환불)">
          <p>
            중복 결제, 금액 과다 청구 등 회사 또는 결제대행사의 오류로 발생한 결제는 사유를 확인한 뒤
            전액 환불합니다.
          </p>
        </Section>

        <Section title="제6조 (환불 방법과 소요 기간)">
          <ul className="list-disc space-y-1 pl-5">
            <li>환불은 원결제수단으로 처리하는 것을 원칙으로 합니다.</li>
            <li>
              카드 결제는 결제대행사를 통해 승인을 취소하며, 취소 확정까지 영업일 기준 3~5일이
              소요됩니다(카드사 사정에 따라 최대 7일).
            </li>
            <li>환불 신청이 접수되면 영업일 기준 3일 이내에 환불 절차를 시작합니다.</li>
          </ul>
        </Section>

        <Section title="제7조 (환불 신청 방법)">
          <p>
            대시보드의 구독 관리 화면에서 해지하거나, 아래 이메일로 신청할 수 있습니다. 신청 시 가입
            정보(상호, 연락처)와 주문번호를 함께 알려 주세요.
          </p>
          <p className="text-slate-400">
            환불 문의:{" "}
            <a href="mailto:owl-support@owl-leak.kr" className="text-amber-400 underline">
              owl-support@owl-leak.kr
            </a>
          </p>
        </Section>

        <Section title="제8조 (자동결제 안내)">
          <ul className="list-disc space-y-1 pl-5">
            <li>정기구독은 매월 결제일에 등록된 카드로 자동 청구됩니다.</li>
            <li>
              자동결제에 실패하면 구독이 연체(past_due) 상태로 전환되어 구독 혜택 이용이 제한될 수
              있습니다. 카드 한도, 유효기간 등을 확인한 뒤 다시 신청해 주세요.
            </li>
          </ul>
        </Section>

        <Section title="제9조 (정책의 변경)">
          <p>
            본 정책을 변경하는 경우 시행 7일 전에 서비스 화면 또는 이메일로 공지합니다. 변경 전에
            결제된 구독에는 변경 전 정책이 적용됩니다.
          </p>
        </Section>

        <div className="mt-14 border-t border-slate-800 pt-6 text-xs text-slate-500">
          <p>부엉이누수탐지랩 · 환불 문의 owl-support@owl-leak.kr</p>
          <p className="mt-2">
            <Link href="/dashboard/billing" className="underline hover:text-slate-300">
              구독 관리로 돌아가기
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
