// 결제 완료 → 서울 CRM(고객 관리 6테이블) 자동 반영 — api/pay/confirm.js 가 부른다.
//
// 토스 승인이 끝나면(confirm ④ 통과) 서울 라임 서버 `POST <AEO_COLLECT_URL origin>/aeo/crm/billing/paid`
// 로 결제 1건을 보낸다. 서버(`CrmApi.billing_paid` → `MemoryStore.crm_record_payment`)가
//   · stores(매장)를 전화번호 → 상호 순으로 찾아 없으면 만들고(상태 '계약'),
//   · clients(계약)를 만들거나 갱신하며(다음 결제일 = 승인일 +1개월),
//   · assets 빈 칸·시작 할 일(tasks)·상담 로그(crm_logs)를 채운다.
//   · 같은 orderId 를 다시 받아도 한 번만 센다(멱등).
// 인증: X-AEO-Secret (Vercel 환경변수 AEO_TRACK_SECRET — api/crm.js·api/lime-task.js 와 같은 값).
// 이 경로는 /api/crm 공개 프록시 허용 목록에 없다 — Vercel 함수에서 서울 서버로만 닿는다.
// 실패해도 결제 승인은 이미 끝났으므로 응답을 막지 않는다. confirm 이 결과를 주문에 남겨
// 성공 페이지 새로고침 때 다시 시도한다.
'use strict';

function crmConfig() {
  const collect = (process.env.AEO_COLLECT_URL || '').trim();
  const secret = (process.env.AEO_TRACK_SECRET || '').trim();
  if (!collect || !secret) return null;
  try { return { url: new URL(collect).origin + '/aeo/crm/billing/paid', secret }; } catch (e) { return null; }
}

/** 주문(결제 완료 기록) → 서울 CRM 에 보내는 최소 필드. */
function payloadOf(paid) {
  return {
    orderId: paid.orderId || '', paymentKey: paid.paymentKey || '', kind: paid.kind || '',
    product: paid.product || 'custom', amount: Number(paid.amount) || 0,
    setupFee: Number(paid.setupFee) || 0, monthlyFee: Number(paid.monthlyFee) || 0, totalOnly: paid.totalOnly === true,
    company: paid.company || '', phone: paid.phone || '', orderName: paid.orderName || '',
    method: paid.method || '', approvedAt: paid.approvedAt || '', receiptUrl: paid.receiptUrl || '',
  };
}

async function syncPayment(paid, opts) {
  const cfg = crmConfig();
  if (!cfg) return { ok: false, skipped: true, error: 'crm not configured' };
  const f = (opts && opts.fetchImpl) || fetch;
  try {
    const r = await f(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-AEO-Secret': cfg.secret },
      body: JSON.stringify(payloadOf(paid)),
      signal: AbortSignal.timeout(8000),
    });
    const data = await r.json().catch(() => null);
    return { ok: r.ok && !!(data && data.ok === true), status: r.status, data };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
}

module.exports = { syncPayment, payloadOf, crmConfig };
