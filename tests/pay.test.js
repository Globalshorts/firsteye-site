// 결제(api/pay) 규칙 — `node --test tests/*.test.js`
// 금액은 서버가 정하고, 승인 전에 저장된 주문 금액과 토스 응답을 대조한다는 것을 확인한다. 실제 토스 호출은 하지 않는다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.TOSS_CLIENT_KEY = 'test_ck_unit';
process.env.TOSS_SECRET_KEY = 'test_sk_unit';
const P = require('../api/_lib/pay');
const { confirm } = require('../api/pay/confirm');
const link = require('../api/pay/link');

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
  return { ok: true, status: 200, data: { orderId: opt.body.orderId, totalAmount: opt.body.amount, status: 'DONE', method: '카드', approvedAt: '2026-12-31T10:00:00+09:00', receipt: { url: 'https://dashboard.tosspayments.com/receipt/x' } } };
};

test('정가 가격표: 첫 달 금액은 (세팅비 + 월관리비) × 1.1', () => {
  assert.equal(P.product('light').total, 297000);
  assert.equal(P.product('standard').total, 462000);
  assert.equal(P.product('premium').total, 869000);
  assert.deepEqual(P.amounts(300000, 120000, 50000), { setupFee: 300000, monthlyFee: 120000, discount: 50000, supply: 370000, vat: 37000, total: 407000 });
  assert.throws(() => P.amounts(100000, 0, 100000));
});

test('상담 없이 결제할 수 있는 상품은 라이트 하나', () => {
  assert.deepEqual(Object.keys(P.CATALOG).filter((k) => P.CATALOG[k].public), ['light']);
});

test('결제 페이지에 적힌 금액과 서버 가격표가 같다', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'checkout', 'index.html'), 'utf8');
  const box = html.slice(html.indexOf('id="checkout"'), html.indexOf('</form>'));
  const p = P.product('light');
  for (const n of [p.setupFee, p.monthlyFee, p.vat, p.total]) assert.ok(box.includes(n.toLocaleString('en-US') + '원'), String(n));
  assert.ok(box.includes('data-product="light"'));
  assert.ok(box.includes('/refund.html'));
  assert.ok(box.includes('3~7영업일'));
});

// 공개하지 않기로 한 문구 목록(이 파일도 배포에서 빠지지만, 글자 그대로 적어 두지 않는다)
const HIDDEN = new RegExp(Buffer.from('7LC966a9fOyEuCDqs7PquYzsp4B8M+qzsyDtlZzsoJV87L+g7Y+wfDE1MCwwMDDsm5A=', 'base64').toString('utf8'));
test('협의·할인 조건은 공개 페이지·문서에 없다', () => {
  const root = path.join(__dirname, '..');
  const files = ['index.html', 'why/index.html', 'examples/index.html', 'pricing/index.html', 'checkout/index.html', 'sample/index.html', 'faq/index.html', 'inquiry/index.html',
                 'pay/index.html', 'pay/success/index.html', 'pay/fail/index.html', 'llms.txt', 'sitemap.xml', 'assets/pay.20261231.js'];
  for (const f of files) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!HIDDEN.test(t), f);
  }
});

test('주문번호: 서명이 맞아야 하고, 바꾸면 거부한다', () => {
  const id = P.newCatalogOrderId('light');
  assert.match(id, /^[A-Za-z0-9_-]{10,64}$/);
  assert.equal(P.readCatalogOrderId(id).amount, 297000);
  assert.equal(P.readCatalogOrderId(id.replace('am-l-', 'am-p-')), null);          // 비싼 상품을 싼 주문번호로
  assert.equal(P.readCatalogOrderId(id.slice(0, -1) + (id.endsWith('0') ? '1' : '0')), null);
  assert.equal(P.readCatalogOrderId(id, Date.now() + (P.ORDER_TTL_SEC + 120) * 1000), null);   // 만료
});

test('승인: 브라우저가 보낸 금액이 주문과 다르면 토스를 부르지 않는다', async () => {
  const calls = [];
  const id = P.newCatalogOrderId('light');
  const out = await confirm({ paymentKey: 'pk', orderId: id, amount: 1000 }, { store: null, toss: tossOk(calls) });
  assert.equal(out.status, 400);
  assert.equal(out.body.code, 'AMOUNT_MISMATCH');
  assert.equal(calls.length, 0);
});

test('승인: 서버 금액으로 토스 승인을 부르고, 저장소가 있으면 결제 완료로 저장한다', async () => {
  const calls = [], store = memStore();
  const id = P.newCatalogOrderId('light');
  const out = await confirm({ paymentKey: 'pk', orderId: id, amount: 297000 }, { store, toss: tossOk(calls) });
  assert.equal(out.status, 200);
  assert.equal(out.body.amount, 297000);
  assert.deepEqual(calls[0][1].body, { paymentKey: 'pk', orderId: id, amount: 297000 });
  assert.equal((await store.getJSON(P.K.order(id))).status, 'paid');
  const again = await confirm({ paymentKey: 'pk', orderId: id, amount: 297000 }, { store, toss: tossOk(calls) });   // 새로고침
  assert.equal(again.status, 200);
  assert.equal(calls.length, 1);
});

test('승인: 토스 응답 금액이 주문과 다르면 확정하지 않는다', async () => {
  const id = P.newCatalogOrderId('light');
  const toss = async (p, opt) => ({ ok: true, status: 200, data: { orderId: id, totalAmount: 1000, status: 'DONE' } });
  const out = await confirm({ paymentKey: 'pk', orderId: id, amount: 297000 }, { store: memStore(), toss });
  assert.equal(out.status, 409);
  assert.equal(out.body.code, 'VERIFY_FAILED');
});

test('승인: 모르는 주문번호는 거부한다', async () => {
  const out = await confirm({ paymentKey: 'pk', orderId: 'am-l-zzzzzz-0000000000-00000000000000000000', amount: 297000 }, { store: memStore(), toss: tossOk([]) });
  assert.equal(out.status, 404);
});

test('개별 결제 링크: 서버가 금액을 계산해 저장하고 한 번만 결제된다', async () => {
  const store = memStore(), calls = [];
  const l = link.build({ customer: '시험업체', plan: 'standard', discount: 50000, expiresInDays: 3 }, Date.now());
  assert.equal(l.total, 407000);
  assert.equal(l.supply, 370000);
  assert.equal(link.publicView(l).status, 'open');
  delete l.ttlSec;
  await store.setJSON(P.K.link(l.token), l);
  const mk = async () => { const id = P.newLinkOrderId(); await store.setJSON(P.K.order(id), { orderId: id, kind: 'link', token: l.token, orderName: l.orderName, amount: l.total, status: 'ready' }); return id; };
  const a = await mk(), b = await mk();
  const first = await confirm({ paymentKey: 'pk1', orderId: a, amount: 407000 }, { store, toss: tossOk(calls) });
  assert.equal(first.status, 200);
  assert.equal((await store.getJSON(P.K.link(l.token))).status, 'used');
  const second = await confirm({ paymentKey: 'pk2', orderId: b, amount: 407000 }, { store, toss: tossOk(calls) });
  assert.equal(second.status, 409);
  assert.equal(calls.length, 1);
  assert.throws(() => link.build({ customer: '', plan: 'light' }, Date.now()));
  assert.throws(() => link.build({ customer: 'x', plan: 'nope' }, Date.now()));
});

test('키는 코드에 없다', () => {
  const root = path.join(__dirname, '..');
  for (const f of ['api/_lib/pay.js', 'api/pay/order.js', 'api/pay/confirm.js', 'api/pay/link.js', 'assets/pay.20261231.js', 'pricing/index.html', 'checkout/index.html', 'pay/index.html']) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/(test|live)_(ck|sk|gck|gsk)_[A-Za-z0-9]{8,}/.test(t), f);
  }
});
