// 에오메이트 결제 공통 모듈 — 가격표·금액 계산·주문번호 서명·주문 저장·토스페이먼츠 호출.
//
// ■ 연동 방식: 토스페이먼츠 "웹사이트 일반결제"(결제창, API 개별 연동 키 test_ck_/live_ck_ · test_sk_/live_sk_).
//   - 일반결제 MID 의 키만 TOSS_CLIENT_KEY / TOSS_SECRET_KEY 에 넣는다.
//   - 빌링(자동결제) MID(bill_chronl359) 의 키는 이 코드에서 쓰지 않는다. 두 MID 는 키가 서로 다르고,
//     빌링 키를 여기에 넣으면 일반결제 승인이 실패한다. 월 관리비 정기결제를 붙일 때는
//     TOSS_BILLING_SECRET_KEY 같은 별도 환경변수로 분리한다.
// ■ 금액 원칙: 결제 금액은 항상 서버가 정한다. 브라우저·주소창이 보낸 금액은 대조에만 쓰고 믿지 않는다.
//   - 정가 상품: 아래 CATALOG 로 서버가 계산한다.
//   - 협의·할인 금액: 사이트에 공개하지 않고, 서버에 저장한 1회용 결제 링크(api/pay/link)로만 받는다.
// ■ 키·시크릿은 환경변수로만 읽는다. 코드·로그·응답에 넣지 않는다(클라이언트 키는 공개 키라 응답에 포함).
'use strict';
const crypto = require('crypto');

const VAT_RATE = 0.1;
// 정가 가격표(부가세 별도, 원). public: true 인 상품만 /pricing·/checkout 에서 상담 없이 결제할 수 있다.
// 2026-12-31: 라이트·스탠다드·프리미엄 세 플랜 모두 바로 결제를 연다.
// 금액을 바꿀 때는 pricing/index.html·checkout/index.html 의 화면 금액도 같은 값으로 맞춘다
// (tests/pay.test.js 가 화면 금액과 이 표가 같은지 확인한다).
const CATALOG = {
  light: { name: '라이트', setupFee: 200000, monthlyFee: 70000, public: true },
  standard: { name: '스탠다드', setupFee: 300000, monthlyFee: 120000, public: true },
  premium: { name: '프리미엄', setupFee: 600000, monthlyFee: 190000, public: true },
};
const CODE = { light: 'l', standard: 's', premium: 'p' };
const PRODUCT_OF = { l: 'light', s: 'standard', p: 'premium' };
const ORDER_TTL_SEC = 60 * 60;                 // 주문을 만든 뒤 결제를 끝낼 수 있는 시간(1시간)
const PAID_KEEP_SEC = 400 * 24 * 60 * 60;      // 결제 완료 주문 보관(약 13개월)

/** 세팅비·월관리비·할인액(모두 부가세 별도) → 공급가·부가세·최종 결제액. */
function amounts(setupFee, monthlyFee, discount) {
  const s = Math.round(Number(setupFee) || 0), m = Math.round(Number(monthlyFee) || 0), d = Math.round(Number(discount) || 0);
  if (s < 0 || m < 0 || d < 0) throw new Error('금액은 0 이상이어야 합니다');
  const supply = s + m - d;
  if (supply <= 0) throw new Error('할인 후 금액이 0원 이하입니다');
  const vat = Math.round(supply * VAT_RATE);
  return { setupFee: s, monthlyFee: m, discount: d, supply, vat, total: supply + vat };
}

function product(code) {
  const p = CATALOG[code];
  if (!p) return null;
  return { code, name: p.name, public: !!p.public, orderName: `에오메이트 ${p.name} 첫 달 (초기 세팅비+1개월 관리비)`, ...amounts(p.setupFee, p.monthlyFee, 0) };
}

// ---- 주문번호 서명(저장소가 없어도 정가 주문을 위조할 수 없게) ----
function signingKey() {
  const explicit = (process.env.PAY_ORDER_SECRET || '').trim();
  if (explicit) return explicit;
  const sk = (process.env.TOSS_SECRET_KEY || '').trim();
  return sk ? crypto.createHash('sha256').update('aeomate-order:' + sk).digest('hex') : '';
}
function sign(text) {
  const key = signingKey();
  if (!key) throw new Error('signing key missing');
  return crypto.createHmac('sha256', key).update(text).digest('hex').slice(0, 20);
}
/** 정가 주문번호: am-{상품}-{시각36}-{난수}-{서명} (토스 규칙: 영문·숫자·-·_ 6~64자). */
function newCatalogOrderId(code, now) {
  const p = product(code);
  const ts = Math.floor((now || Date.now()) / 1000).toString(36);
  const rnd = crypto.randomBytes(5).toString('hex');
  const body = `am-${CODE[code]}-${ts}-${rnd}`;
  return `${body}-${sign(`${body}|${p.total}`)}`;
}
/** 정가 주문번호를 검증해 서버 가격표의 금액을 돌려준다. 위조·만료면 null. */
function readCatalogOrderId(orderId, now) {
  const m = /^am-([lsp])-([0-9a-z]{5,9})-([0-9a-f]{10})-([0-9a-f]{20})$/.exec(String(orderId || ''));
  if (!m) return null;
  const p = product(PRODUCT_OF[m[1]]);
  if (!p) return null;
  let expect;
  try { expect = sign(`am-${m[1]}-${m[2]}-${m[3]}|${p.total}`); } catch (e) { return null; }
  if (!safeEqual(expect, m[4])) return null;
  const created = parseInt(m[2], 36) * 1000;
  const age = (now || Date.now()) - created;
  if (!(age >= -60000 && age <= ORDER_TTL_SEC * 1000)) return null;
  return { kind: 'catalog', product: p.code, orderName: p.orderName, amount: p.total, createdAt: new Date(created).toISOString() };
}
function newLinkOrderId() {
  return `am-k-${Math.floor(Date.now() / 1000).toString(36)}-${crypto.randomBytes(8).toString('hex')}`;
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---- 저장소: Upstash Redis REST(Vercel 연동 시 KV_REST_API_URL·KV_REST_API_TOKEN 이 자동으로 들어온다) ----
function storeConfig() {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  return url && token ? { url, token } : null;
}
function makeStore(fetchImpl) {
  const cfg = storeConfig();
  if (!cfg) return null;
  const f = fetchImpl || fetch;
  async function cmd(...args) {
    const r = await f(cfg.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.error) throw new Error('store error');
    return j.result;
  }
  return {
    async getJSON(key) { const v = await cmd('GET', key); if (!v) return null; try { return JSON.parse(v); } catch (e) { return null; } },
    async setJSON(key, value, ttlSec) { return ttlSec ? cmd('SET', key, JSON.stringify(value), 'EX', String(ttlSec)) : cmd('SET', key, JSON.stringify(value)); },
    /** 없을 때만 쓴다(선점). 썼으면 true. */
    async setNX(key, value, ttlSec) { return (await cmd('SET', key, String(value), 'NX', 'EX', String(ttlSec))) === 'OK'; },
    async get(key) { return cmd('GET', key); },
    async del(key) { return cmd('DEL', key); },
  };
}
const K = {
  order: (id) => `pay:order:${id}`,
  link: (token) => `pay:link:${token}`,
  linkLock: (token) => `pay:linklock:${token}`,
};

// ---- 토스페이먼츠 ----
const TOSS_API = 'https://api.tosspayments.com';
function tossKeys() {
  const clientKey = (process.env.TOSS_CLIENT_KEY || '').trim();
  const secretKey = (process.env.TOSS_SECRET_KEY || '').trim();
  return clientKey && secretKey ? { clientKey, secretKey } : null;
}
async function toss(path, { method = 'GET', body, fetchImpl } = {}) {
  const keys = tossKeys();
  if (!keys) throw new Error('toss keys missing');
  const r = await (fetchImpl || fetch)(TOSS_API + path, {
    method,
    headers: {
      Authorization: 'Basic ' + Buffer.from(keys.secretKey + ':').toString('base64'),   // 시크릿 키 뒤에 콜론을 붙여 인코딩
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const data = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, data: data || {} };
}

// ---- 요청 처리 공통 ----
function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(typeof req.body === 'string' ? req.body : ''); } catch (e) { return {}; }
}
function clean(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}
function digits(v) { return String(v == null ? '' : v).replace(/\D/g, '').slice(0, 15); }
/** 결제 응답은 캐시하지 않는다. */
function send(res, status, payload) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(payload);
}
const hits = new Map();
/** 같은 IP 의 과도한 요청을 막는다(함수 인스턴스 단위의 가벼운 제한). */
function limited(ip, max, windowMs) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}
function clientIp(req) { return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || '-'; }

module.exports = {
  CATALOG, VAT_RATE, ORDER_TTL_SEC, PAID_KEEP_SEC, K,
  amounts, product, newCatalogOrderId, readCatalogOrderId, newLinkOrderId, safeEqual,
  makeStore, storeConfig, tossKeys, toss, readBody, clean, digits, send, limited, clientIp,
};
