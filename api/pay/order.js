// POST /api/pay/order — 주문 생성. 서버가 금액을 정하고(정가 가격표 또는 서버에 저장된 개별 결제 링크),
// 결제창에 넘길 주문번호·금액·주문명을 돌려준다. 브라우저가 보낸 금액은 받지 않는다.
//   본문: { product: "light", company, phone, agree: true }   — 정가 바로 결제(/checkout)
//         { token: "...", agree: true }                        — 개별 결제 링크(/pay?t=...)
'use strict';
const crypto = require('crypto');
const P = require('../_lib/pay');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return P.send(res, 405, { ok: false, error: 'method not allowed' });
  const keys = P.tossKeys();
  if (!keys) return P.send(res, 503, { ok: false, code: 'PAY_NOT_READY', error: '온라인 결제를 준비 중입니다. 전화나 문자로 문의해 주세요.' });
  if (P.limited(P.clientIp(req), 12, 10 * 60 * 1000)) return P.send(res, 429, { ok: false, error: '요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' });

  const body = P.readBody(req) || {};
  if (body.agree !== true) return P.send(res, 400, { ok: false, error: '약관과 환불 정책에 동의해 주세요.' });
  const store = P.makeStore();
  const customerKey = crypto.randomUUID();           // 비회원 결제 — 주문마다 새로 만든 무작위 값
  const now = new Date().toISOString();

  try {
    // ---- 개별 결제 링크 ----
    if (body.token) {
      if (!store) return P.send(res, 503, { ok: false, error: '개별 결제 링크를 아직 쓸 수 없습니다.' });
      const token = P.clean(body.token, 80);
      if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return P.send(res, 404, { ok: false, error: '결제 링크를 찾지 못했습니다.' });
      const link = await store.getJSON(P.K.link(token));
      if (!link) return P.send(res, 404, { ok: false, error: '결제 링크를 찾지 못했습니다.' });
      if (link.status === 'used') return P.send(res, 409, { ok: false, code: 'LINK_USED', error: '이미 결제가 끝난 링크입니다.' });
      if (Date.parse(link.expiresAt) < Date.now()) return P.send(res, 410, { ok: false, code: 'LINK_EXPIRED', error: '기한이 지난 링크입니다. 담당자에게 새 링크를 요청해 주세요.' });
      const orderId = P.newLinkOrderId();
      const order = { orderId, kind: 'link', token, product: link.plan, orderName: link.orderName, amount: link.total,
                      setupFee: link.setupFee, monthlyFee: link.monthlyFee, discount: link.discount, totalOnly: link.totalOnly === true,
                      company: link.customer, phone: link.phone, status: 'ready', createdAt: now };
      await store.setJSON(P.K.order(orderId), order, P.ORDER_TTL_SEC);
      console.log('[aeomate:pay:order]', JSON.stringify({ orderId, kind: 'link', amount: order.amount, at: now }));
      return P.send(res, 200, { ok: true, orderId, amount: order.amount, orderName: order.orderName, clientKey: keys.clientKey, customerKey,
                                customerName: link.customer || '', customerPhone: P.digits(link.phone) });
    }

    // ---- 정가 바로 결제 ----
    const prod = P.product(P.clean(body.product, 20));
    if (!prod || !prod.public) return P.send(res, 400, { ok: false, error: '지금 바로 결제할 수 없는 상품입니다.' });
    const company = P.clean(body.company, 60), phone = P.digits(body.phone);
    if (!company || phone.length < 8) return P.send(res, 400, { ok: false, error: '업체명과 연락처를 적어 주세요.' });
    const orderId = P.newCatalogOrderId(prod.code);
    const order = { orderId, kind: 'catalog', product: prod.code, orderName: prod.orderName, amount: prod.total,
                    setupFee: prod.setupFee, monthlyFee: prod.monthlyFee, discount: 0, supply: prod.supply, vat: prod.vat,
                    company, phone, status: 'ready', createdAt: now };
    if (store) await store.setJSON(P.K.order(orderId), order, P.ORDER_TTL_SEC);
    // 저장소가 없어도 누가 주문했는지 함수 로그로 남긴다(Vercel > Logs). 카드 정보는 이 서버를 지나지 않는다.
    console.log('[aeomate:pay:order]', JSON.stringify({ orderId, kind: 'catalog', product: prod.code, amount: prod.total, company, phone, stored: !!store, at: now }));
    return P.send(res, 200, { ok: true, orderId, amount: prod.total, orderName: prod.orderName, clientKey: keys.clientKey, customerKey,
                              customerName: company, customerPhone: phone });
  } catch (e) {
    console.error('[aeomate:pay:order:error]', e && e.message);
    return P.send(res, 502, { ok: false, error: '주문을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
  }
};
