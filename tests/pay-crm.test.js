// 결제 → 서울 CRM(고객 관리 6테이블) 자동 반영 — `node --test tests/*.test.js`
// 실제 토스·서울 서버 없이 fetch 를 가짜로 바꿔 본다. api/_lib/crm-sync.js · api/pay/confirm.js · api/pay/order.js · api/crm.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.TOSS_CLIENT_KEY = 'test_ck_unit';
process.env.TOSS_SECRET_KEY = 'test_sk_unit';
const P = require('../api/_lib/pay');
const { confirm } = require('../api/pay/confirm');
const { syncPayment, payloadOf } = require('../api/_lib/crm-sync');
const link = require('../api/pay/link');
const orderHandler = require('../api/pay/order');

const COLLECT = 'http://158.247.226.251:8787/aeo/collect';
const SECRET = 'server-secret-for-test';
const realFetch = global.fetch;

function setCrmEnv() {
  process.env.AEO_COLLECT_URL = COLLECT;
  process.env.AEO_TRACK_SECRET = SECRET;
}
function clearCrmEnv() {
  delete process.env.AEO_COLLECT_URL;
  delete process.env.AEO_TRACK_SECRET;
}

function memStore() {
  const m = new Map();
  return {
    m,
    async getJSON(k) { return m.has(k) ? JSON.parse(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, JSON.stringify(v)); return 'OK'; },
    async setNX(k, v) { if (m.has(k)) return false; m.set(k, String(v)); return true; },
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async del(k) { m.delete(k); return 1; },
  };
}
const tossOk = (calls) => async (p, opt) => {
  calls.push([p, opt]);
  return { ok: true, status: 200, data: { orderId: opt.body.orderId, totalAmount: opt.body.amount, status: 'DONE', method: '카드', approvedAt: '2026-12-31T10:00:00+09:00', receipt: { url: 'https://receipt/x' } } };
};

const PAID = {
  orderId: 'am-l-abc-123', paymentKey: 'pk_1', kind: 'catalog', product: 'light', amount: 297000,
  setupFee: 200000, monthlyFee: 70000, company: '김세종한의원', phone: '0421234567',
  orderName: '에오메이트 라이트 첫 달', method: '카드', approvedAt: '2026-12-31T10:00:00+09:00',
  receiptUrl: 'https://receipt/x',
};

test('payloadOf: 서울 CRM 에 보내는 최소 필드만 담는다(금액·요금제·업체·연락처·승인시각)', () => {
  assert.deepEqual(payloadOf(PAID), {
    orderId: 'am-l-abc-123', paymentKey: 'pk_1', kind: 'catalog', product: 'light', amount: 297000,
    setupFee: 200000, monthlyFee: 70000, totalOnly: false, company: '김세종한의원', phone: '0421234567',
    orderName: '에오메이트 라이트 첫 달', method: '카드', approvedAt: '2026-12-31T10:00:00+09:00', receiptUrl: 'https://receipt/x',
  });
});

test('syncPayment: 서울 서버 /aeo/crm/billing/paid 로 X-AEO-Secret 을 붙여 보낸다', async () => {
  setCrmEnv();
  const calls = [];
  const out = await syncPayment(PAID, { fetchImpl: async (url, opts) => { calls.push([url, opts]); return { ok: true, status: 200, json: async () => ({ ok: true, store_id: 5, duplicate: false }) }; } });
  assert.equal(out.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'http://158.247.226.251:8787/aeo/crm/billing/paid');   // /aeo/collect 이 아니라 같은 origin 의 CRM 경로
  assert.equal(calls[0][1].method, 'POST');
  assert.equal(calls[0][1].headers['X-AEO-Secret'], SECRET);
  assert.equal(calls[0][1].headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0][1].body), payloadOf(PAID));
});

test('syncPayment: 설정이 없으면 skipped, 서버 오류·예외는 ok:false 로 돌려준다(결제 승인은 막지 않는다)', async () => {
  const saved = [process.env.AEO_COLLECT_URL, process.env.AEO_TRACK_SECRET];
  clearCrmEnv();
  assert.deepEqual(await syncPayment(PAID, { fetchImpl: async () => { throw new Error('should not call'); } }), { ok: false, skipped: true, error: 'crm not configured' });
  setCrmEnv();
  const bad = await syncPayment(PAID, { fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({ ok: false, error: 'x' }) }) });
  assert.equal(bad.ok, false); assert.equal(bad.status, 500);
  const thrown = await syncPayment(PAID, { fetchImpl: async () => { throw new Error('timeout'); } });
  assert.equal(thrown.ok, false); assert.match(thrown.error, /timeout/);
  if (saved[0] === undefined) delete process.env.AEO_COLLECT_URL; else process.env.AEO_COLLECT_URL = saved[0];
  if (saved[1] === undefined) delete process.env.AEO_TRACK_SECRET; else process.env.AEO_TRACK_SECRET = saved[1];
});

test('confirm: 승인 뒤 CRM 에 한 번 반영하고 결과를 주문에 남긴다 — 새로고침엔 다시 부르지 않는다', async () => {
  const store = memStore(), calls = [], synced = [];
  const id = P.newCatalogOrderId('light');
  await store.setJSON(P.K.order(id), { orderId: id, kind: 'catalog', product: 'light', orderName: '라이트 첫 달', amount: 297000,
    setupFee: 200000, monthlyFee: 70000, company: '김세종한의원', phone: '0421234567', status: 'ready' });
  const syncCrm = async (paid) => { synced.push(paid); return { ok: true }; };
  const out = await confirm({ paymentKey: 'pk', orderId: id, amount: 297000 }, { store, toss: tossOk(calls), syncCrm });
  assert.equal(out.status, 200);
  assert.equal(synced.length, 1);
  assert.equal(synced[0].orderId, id);
  assert.equal(synced[0].company, '김세종한의원');
  assert.equal(synced[0].product, 'light');
  assert.equal(synced[0].setupFee, 200000);
  assert.equal(synced[0].approvedAt, '2026-12-31T10:00:00+09:00');
  assert.equal((await store.getJSON(P.K.order(id))).crmSync, 'ok');
  const again = await confirm({ paymentKey: 'pk', orderId: id, amount: 297000 }, { store, toss: tossOk(calls), syncCrm });
  assert.equal(again.status, 200);
  assert.equal(synced.length, 1);                     // 새로고침 — 이미 ok 라 다시 안 부른다
  assert.equal(calls.length, 1);
});

test('confirm: CRM 반영이 실패해도 결제는 성공이고, 새로고침 때 다시 시도한다(멱등)', async () => {
  const store = memStore(), calls = [];
  const id = P.newCatalogOrderId('light');
  await store.setJSON(P.K.order(id), { orderId: id, kind: 'catalog', product: 'light', orderName: '라이트 첫 달', amount: 297000, status: 'ready' });
  let n = 0;
  const syncCrm = async () => { n += 1; return n === 1 ? { ok: false, error: 'down' } : { ok: true }; };
  const first = await confirm({ paymentKey: 'pk', orderId: id, amount: 297000 }, { store, toss: tossOk(calls), syncCrm });
  assert.equal(first.status, 200);                    // 결제 승인은 그대로
  assert.equal((await store.getJSON(P.K.order(id))).crmSync, 'failed');
  const second = await confirm({ paymentKey: 'pk', orderId: id, amount: 297000 }, { store, toss: tossOk(calls), syncCrm });
  assert.equal(second.status, 200);
  assert.equal(n, 2);
  assert.equal((await store.getJSON(P.K.order(id))).crmSync, 'ok');
});

test('confirm: syncCrm:null 이면 CRM 을 건드리지 않는다(기본값=설정 없으면 skipped 도 기록 없음)', async () => {
  const store = memStore(), calls = [];
  const id = P.newCatalogOrderId('light');
  const out = await confirm({ paymentKey: 'pk', orderId: id, amount: 297000 }, { store, toss: tossOk(calls), syncCrm: null });
  assert.equal(out.status, 200);
});

test('개별 결제 링크 주문에는 요금제·금액 구성·totalOnly 가 함께 저장된다', async () => {
  // 팀 결제 링크(총액 지정) — link.build(total) 는 totalOnly: true 로 저장한다
  const teamLink = link.build({ customer: '시험업체', phone: '010-1111-2222', plan: 'standard', total: 400000, expiresInDays: 3, memo: '팀 결제 링크' }, Date.now());
  delete teamLink.ttlSec;
  const kv = new Map([[P.K.link(teamLink.token), JSON.stringify(teamLink)]]);
  process.env.KV_REST_API_URL = 'https://kv.test';
  process.env.KV_REST_API_TOKEN = 'kv-token';
  global.fetch = async (url, opts) => {
    const args = JSON.parse(opts.body);
    if (args[0] === 'GET') return { ok: true, status: 200, json: async () => ({ result: kv.get(args[1]) ?? null }) };
    if (args[0] === 'SET') { kv.set(args[1], args[2]); return { ok: true, status: 200, json: async () => ({ result: 'OK' }) }; }
    throw new Error('unexpected kv ' + args[0]);
  };
  const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; }, status(c) { this.statusCode = c; return this; }, json(o) { this.body = o; return this; } };
  await orderHandler({ method: 'POST', headers: { 'x-forwarded-for': '1.1.1.1' }, body: { token: teamLink.token, agree: true } }, res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const stored = JSON.parse(kv.get(P.K.order(res.body.orderId)));
  assert.equal(stored.kind, 'link');
  assert.equal(stored.product, 'standard');
  assert.equal(stored.amount, 400000);
  assert.equal(stored.totalOnly, true);
  assert.equal(stored.setupFee, teamLink.setupFee);
  assert.equal(stored.monthlyFee, 0);
  assert.equal(stored.company, '시험업체');
  global.fetch = realFetch;

  // 정가 주문 — 세팅비·월 관리비가 그대로 실린다
  const kv2 = new Map();
  global.fetch = async (url, opts) => {
    const args = JSON.parse(opts.body);
    if (args[0] === 'GET') return { ok: true, status: 200, json: async () => ({ result: kv2.get(args[1]) ?? null }) };
    if (args[0] === 'SET') { kv2.set(args[1], args[2]); return { ok: true, status: 200, json: async () => ({ result: 'OK' }) }; }
    throw new Error('unexpected kv ' + args[0]);
  };
  const res2 = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; }, status(c) { this.statusCode = c; return this; }, json(o) { this.body = o; return this; } };
  await orderHandler({ method: 'POST', headers: { 'x-forwarded-for': '1.1.1.2' }, body: { product: 'premium', company: '정가업체', phone: '010-2222-3333', agree: true } }, res2);
  assert.equal(res2.statusCode, 200, JSON.stringify(res2.body));
  const stored2 = JSON.parse(kv2.get(P.K.order(res2.body.orderId)));
  assert.equal(stored2.setupFee, 600000);
  assert.equal(stored2.monthlyFee, 190000);
  assert.equal(stored2.amount, 869000);
  assert.equal(stored2.totalOnly, undefined);
  global.fetch = realFetch;
});

test('/api/crm 프록시: clients·db/overview 는 통과, billing/paid 는 허용 목록에 없다(서버-서버 전용)', async () => {
  const proxy = require('../api/crm.js');
  const src = fs.readFileSync(path.join(__dirname, '..', 'api', 'crm.js'), 'utf8');
  assert.ok(src.includes('|clients)'));
  assert.ok(src.includes('db\\/overview'));
  const m = /const SUB = (\/.*\/);/.exec(src);
  assert.ok(m, 'SUB 정규식');
  const SUB = eval(m[1]);   // eslint-disable-line no-eval
  for (const ok of ['clients', 'db/overview', 'leads/12', 'leads/12/logs', 'members', 'onboarding/3/photos/1', 'audits/7']) {
    assert.ok(SUB.test(ok), ok);
  }
  assert.equal(SUB.test('billing/paid'), false);       // 공개 프록시로는 닿지 않는다
  assert.equal(typeof proxy, 'function');
});
