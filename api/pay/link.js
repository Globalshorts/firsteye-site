// /api/pay/link — 고객별 1회용 결제 링크(협의·할인 금액용). 금액은 사이트에 공개하지 않고 서버에만 저장한다.
//
//   POST (관리자) — 헤더 X-Pay-Admin-Key: $PAY_ADMIN_KEY
//     본문 { customer, phone?, plan: "light"|"standard"|"premium"|"custom", setupFee?, monthlyFee?, discount?, orderName?, memo?, expiresInDays? }
//       · plan 이 정가 상품이면 setupFee·monthlyFee 는 가격표 값이 기본이고, discount(부가세 별도 할인액)만 주면 된다.
//       · 서버가 공급가 = 세팅비 + 월관리비 − 할인액, 부가세 = 공급가의 10%, 최종액 = 공급가 + 부가세 를 계산해 저장한다.
//       · total(부가세 포함 금액)을 주면 그 금액이 최종 결제액이 된다 — 팀 결제 링크(api/team/pay-link)가 쓴다.
//         공급가 = total ÷ 1.1(원 단위 반올림), 부가세 = total − 공급가, totalOnly: true 로 저장.
//     응답 { ok, url, token, link }
//   GET ?t=토큰 — 결제 페이지(/pay?t=…)가 보여 줄 내용. 저장된 값만 돌려주고, 주소창의 금액은 받지 않는다.
//
//   저장되는 링크(pay:link:{token}):
//     { token, customer, phone, plan, orderName, setupFee, monthlyFee, discount, supply, vat, total,
//       memo, status: "open"|"used", createdAt, expiresAt, usedAt?, orderId? }
//   1회 사용: 승인 직전에 pay:linklock:{token} 을 선점하고, 승인되면 status 를 used 로 바꾼다(api/pay/confirm.js).
'use strict';
const crypto = require('crypto');
const P = require('../_lib/pay');

function publicView(link) {
  const expired = Date.parse(link.expiresAt) < Date.now();
  return { customer: link.customer, orderName: link.orderName, setupFee: link.setupFee, monthlyFee: link.monthlyFee, discount: link.discount,
           supply: link.supply, vat: link.vat, total: link.total, expiresAt: link.expiresAt, totalOnly: link.totalOnly === true,
           status: link.status === 'used' ? 'used' : expired ? 'expired' : 'open' };
}

function build(body, now) {
  const customer = P.clean(body.customer, 60);
  if (!customer) throw new Error('customer(업체명)가 필요합니다');
  const plan = P.clean(body.plan, 20) || 'custom';
  const base = P.CATALOG[plan];
  if (!base && plan !== 'custom') throw new Error('plan 은 light·standard·premium·custom 중 하나입니다');
  const num = (v, d) => (v === undefined || v === null || v === '' ? d : Number(v));
  const direct = num(body.total, NaN);
  let a, totalOnly = false;
  if (Number.isFinite(direct)) {
    // 부가세 포함 금액을 직접 지정 — 금액이 최종 결제액이 되도록 공급가·부가세를 나눈다.
    const total = Math.round(direct);
    if (total < 1000) throw new Error('total(부가세 포함 금액)은 1,000원 이상이어야 합니다');
    const supply = Math.round(total / (1 + P.VAT_RATE));
    a = { setupFee: supply, monthlyFee: 0, discount: 0, supply, vat: total - supply, total };
    totalOnly = true;
  } else {
    const setupFee = num(body.setupFee, base ? base.setupFee : NaN), monthlyFee = num(body.monthlyFee, base ? base.monthlyFee : 0), discount = num(body.discount, 0);
    if (![setupFee, monthlyFee, discount].every((n) => Number.isFinite(n) && n >= 0)) throw new Error('setupFee·monthlyFee·discount 는 0 이상의 숫자입니다');
    a = P.amounts(setupFee, monthlyFee, discount);
  }
  const days = Math.min(30, Math.max(1, Math.round(num(body.expiresInDays, 7)) || 7));
  const token = crypto.randomBytes(24).toString('base64url');
  return { token, customer, phone: P.digits(body.phone), plan,
           orderName: P.clean(body.orderName, 90) || `에오메이트 ${base ? base.name : '맞춤'} 첫 달`,
           ...a, ...(totalOnly ? { totalOnly: true } : {}), memo: P.clean(body.memo, 300), status: 'open',
           createdAt: new Date(now).toISOString(), expiresAt: new Date(now + days * 86400000).toISOString(), ttlSec: days * 86400 + 86400 };
}

module.exports = async function handler(req, res) {
  const store = P.makeStore();
  if (!store) return P.send(res, 503, { ok: false, error: '개별 결제 링크 저장소가 연결되지 않았습니다.' });

  if (req.method === 'GET') {
    if (P.limited(P.clientIp(req), 40, 10 * 60 * 1000)) return P.send(res, 429, { ok: false, error: '요청이 너무 많습니다.' });
    const token = P.clean(req.query && req.query.t, 80);
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return P.send(res, 404, { ok: false, error: '결제 링크를 찾지 못했습니다.' });
    try {
      const link = await store.getJSON(P.K.link(token));
      if (!link) return P.send(res, 404, { ok: false, error: '결제 링크를 찾지 못했습니다.' });
      return P.send(res, 200, { ok: true, link: publicView(link) });
    } catch (e) { return P.send(res, 502, { ok: false, error: '결제 링크를 불러오지 못했습니다.' }); }
  }

  if (req.method === 'POST') {
    const adminKey = (process.env.PAY_ADMIN_KEY || '').trim();
    const given = String(req.headers['x-pay-admin-key'] || '');
    if (!adminKey || adminKey.length < 16 || !P.safeEqual(adminKey, given)) return P.send(res, 401, { ok: false, error: 'unauthorized' });
    let link;
    try { link = build(P.readBody(req) || {}, Date.now()); } catch (e) { return P.send(res, 400, { ok: false, error: e.message }); }
    const ttl = link.ttlSec; delete link.ttlSec;
    try {
      await store.setJSON(P.K.link(link.token), link, ttl);
    } catch (e) { return P.send(res, 502, { ok: false, error: '링크를 저장하지 못했습니다.' }); }
    console.log('[aeomate:pay:link]', JSON.stringify({ customer: link.customer, plan: link.plan, total: link.total, expiresAt: link.expiresAt }));
    const origin = 'https://' + String(req.headers.host || 'aeomate.kr');
    return P.send(res, 200, { ok: true, url: `${origin}/pay?t=${link.token}`, token: link.token, link: publicView(link) });
  }
  return P.send(res, 405, { ok: false, error: 'method not allowed' });
};
module.exports.build = build;
module.exports.publicView = publicView;
