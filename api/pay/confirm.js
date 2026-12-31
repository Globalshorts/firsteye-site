// POST /api/pay/confirm — 결제 승인. 결제창 인증이 끝난 뒤 성공 페이지가 { paymentKey, orderId, amount } 를 보낸다.
// 순서: ① 서버에 저장된(또는 서명으로 검증한) 주문 금액을 찾는다 ② 브라우저가 보낸 금액과 다르면 승인하지 않는다
//       ③ 토스페이먼츠 승인 API 를 서버 금액으로 호출한다 ④ 토스 응답의 금액·주문번호·상태를 다시 대조한 뒤 확정한다.
//       ⑤ 확정 뒤 서울 CRM(고객 관리 6테이블)에 매장·계약을 자동 반영한다(api/_lib/crm-sync.js — 실패해도 승인은 그대로).
'use strict';
const P = require('../_lib/pay');
const { syncPayment } = require('../_lib/crm-sync');

function summary(order, pay) {
  return { ok: true, orderId: order.orderId, orderName: order.orderName, amount: order.amount,
           method: (pay && pay.method) || order.method || '', approvedAt: (pay && pay.approvedAt) || order.approvedAt || '',
           receiptUrl: (pay && pay.receipt && pay.receipt.url) || order.receiptUrl || '' };
}

async function confirm(input, deps) {
  const store = deps.store, toss = deps.toss;
  const orderId = P.clean(input.orderId, 64), paymentKey = P.clean(input.paymentKey, 200), amount = Number(input.amount);
  if (!orderId || !paymentKey || !Number.isFinite(amount)) return { status: 400, body: { ok: false, error: '결제 정보가 올바르지 않습니다.' } };

  // ⑤ CRM 반영 결과를 주문에 남긴다('ok'|'failed'). 설정이 없으면(skipped) 아무것도 남기지 않는다.
  //    deps.syncCrm === null 이면 끔(테스트). 실패해도 결제 승인 응답은 그대로 간다.
  async function recordCrm(paid) {
    if (deps.syncCrm === null) return '';
    let cs = 'failed';
    try {
      const out = await (deps.syncCrm || syncPayment)(paid);
      cs = out && out.skipped ? '' : (out && out.ok ? 'ok' : 'failed');
    } catch (e) { cs = 'failed'; }
    if (cs) {
      paid.crmSync = cs;
      if (store) await store.setJSON(P.K.order(orderId), paid, P.PAID_KEEP_SEC).catch(() => {});
    }
    if (cs === 'failed') console.error('[aeomate:pay:crm:fail]', JSON.stringify({ orderId }));
    return cs;
  }

  // ① 서버가 아는 주문 금액
  let order = store ? await store.getJSON(P.K.order(orderId)) : null;
  if (!order) {
    const signed = P.readCatalogOrderId(orderId);          // 정가 주문은 저장소 없이도 서명으로 확인한다
    if (signed) order = { orderId, ...signed, status: 'ready' };
  }
  if (!order) return { status: 404, body: { ok: false, code: 'ORDER_NOT_FOUND', error: '주문을 찾지 못했습니다. 결제가 되지 않았으니 처음부터 다시 진행해 주세요.' } };
  if (order.status === 'paid') {                                       // 성공 페이지 새로고침
    if (order.crmSync !== 'ok' && store) await recordCrm(order);        // CRM 반영이 덜 됐으면 다시 시도(같은 주문은 서버가 한 번만 센다)
    return { status: 200, body: summary(order) };
  }

  // ② 주소창·브라우저 금액은 믿지 않고 대조만 한다
  if (amount !== order.amount) {
    console.error('[aeomate:pay:mismatch]', JSON.stringify({ orderId, sent: amount, expected: order.amount }));
    return { status: 400, body: { ok: false, code: 'AMOUNT_MISMATCH', error: '결제 금액이 주문 금액과 달라 승인하지 않았습니다. 결제는 진행되지 않았습니다.' } };
  }

  // 개별 결제 링크는 한 번만 — 승인 전에 선점한다
  let locked = false;
  if (order.kind === 'link') {
    if (!store) return { status: 503, body: { ok: false, error: '개별 결제 링크를 아직 쓸 수 없습니다.' } };
    const link = await store.getJSON(P.K.link(order.token));
    if (!link || link.status === 'used' || link.total !== order.amount) return { status: 409, body: { ok: false, code: 'LINK_USED', error: '이미 결제가 끝났거나 바뀐 링크입니다. 결제는 진행되지 않았습니다.' } };
    locked = await store.setNX(P.K.linkLock(order.token), orderId, 15 * 60);
    if (!locked && (await store.get(P.K.linkLock(order.token))) !== orderId) return { status: 409, body: { ok: false, code: 'LINK_BUSY', error: '이 링크로 다른 결제가 진행 중입니다. 잠시 뒤 다시 확인해 주세요.' } };
  }

  // ③ 승인 — 금액은 서버 값으로 보낸다
  let r = await toss('/v1/payments/confirm', { method: 'POST', body: { paymentKey, orderId, amount: order.amount } });
  if (!r.ok && r.data && r.data.code === 'ALREADY_PROCESSED_PAYMENT') {
    r = await toss('/v1/payments/orders/' + encodeURIComponent(orderId));        // 이미 승인된 결제 — 조회해서 같은 검증을 한다
  }
  if (!r.ok) {
    if (order.kind === 'link' && store) await store.del(P.K.linkLock(order.token)).catch(() => {});
    console.error('[aeomate:pay:confirm:fail]', JSON.stringify({ orderId, code: r.data && r.data.code, status: r.status }));
    return { status: 400, body: { ok: false, code: (r.data && r.data.code) || 'CONFIRM_FAILED', error: (r.data && r.data.message) || '결제 승인에 실패했습니다. 결제는 진행되지 않았습니다.' } };
  }

  // ④ 토스 응답을 서버 주문과 다시 대조
  const pay = r.data;
  if (pay.orderId !== orderId || Number(pay.totalAmount) !== order.amount || pay.status !== 'DONE') {
    console.error('[aeomate:pay:verify:fail]', JSON.stringify({ orderId, tossOrderId: pay.orderId, total: pay.totalAmount, status: pay.status, expected: order.amount }));
    return { status: 409, body: { ok: false, code: 'VERIFY_FAILED', error: '결제 결과를 확인하지 못했습니다. 010-4915-3066 으로 연락 주시면 바로 확인해 드리겠습니다.' } };
  }

  const paid = { ...order, status: 'paid', paymentKey, method: pay.method || '', approvedAt: pay.approvedAt || new Date().toISOString(),
                 receiptUrl: (pay.receipt && pay.receipt.url) || '' };
  if (store) {
    await store.setJSON(P.K.order(orderId), paid, P.PAID_KEEP_SEC).catch(() => {});
    if (order.kind === 'link') {
      const link = await store.getJSON(P.K.link(order.token)).catch(() => null);
      if (link) await store.setJSON(P.K.link(order.token), { ...link, status: 'used', usedAt: paid.approvedAt, orderId }, P.PAID_KEEP_SEC).catch(() => {});
    }
  }
  console.log('[aeomate:pay:paid]', JSON.stringify({ orderId, kind: order.kind, product: order.product, amount: order.amount, method: paid.method, approvedAt: paid.approvedAt }));
  await recordCrm(paid);                                               // 결제 → 서울 CRM 매장·계약 자동 반영
  return { status: 200, body: summary(paid, pay) };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return P.send(res, 405, { ok: false, error: 'method not allowed' });
  if (!P.tossKeys()) return P.send(res, 503, { ok: false, code: 'PAY_NOT_READY', error: '온라인 결제를 준비 중입니다.' });
  if (P.limited(P.clientIp(req), 20, 10 * 60 * 1000)) return P.send(res, 429, { ok: false, error: '요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' });
  try {
    const out = await confirm(P.readBody(req) || {}, { store: P.makeStore(), toss: P.toss });
    return P.send(res, out.status, out.body);
  } catch (e) {
    console.error('[aeomate:pay:confirm:error]', e && e.message);
    return P.send(res, 502, { ok: false, code: 'CONFIRM_ERROR', error: '결제 확인 중 문제가 생겼습니다. 010-4915-3066 으로 연락 주시면 바로 확인해 드리겠습니다.' });
  }
};
module.exports.confirm = confirm;
