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

test('세 플랜 모두 상담 없이 바로 결제할 수 있고, 상품명·금액이 정해져 있다', () => {
  assert.deepEqual(Object.keys(P.CATALOG).filter((k) => P.CATALOG[k].public), ['light', 'standard', 'premium']);
  assert.equal(P.product('light').orderName, '에오메이트 라이트 첫 달 (초기 세팅비+1개월 관리비)');
  assert.equal(P.product('standard').orderName, '에오메이트 스탠다드 첫 달 (초기 세팅비+1개월 관리비)');
  assert.equal(P.product('premium').orderName, '에오메이트 프리미엄 첫 달 (초기 세팅비+1개월 관리비)');
  const expect = { light: [200000, 70000, 27000, 297000], standard: [300000, 120000, 42000, 462000], premium: [600000, 190000, 79000, 869000] };
  for (const k of Object.keys(expect)) {
    const p = P.product(k);
    assert.deepEqual([p.setupFee, p.monthlyFee, p.vat, p.total], expect[k], k);
    assert.equal(p.supply, p.setupFee + p.monthlyFee, k);
  }
});

test('결제 페이지 선택기·금액표·버튼에 적힌 금액과 서버 가격표가 같다', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'checkout', 'index.html'), 'utf8');
  const box = html.slice(html.indexOf('id="checkout"'), html.indexOf('</form>'));
  for (const k of ['light', 'standard', 'premium']) {
    const p = P.product(k);
    assert.ok(box.includes(`value="${k}" data-name="${p.name}" data-setup="${p.setupFee}" data-monthly="${p.monthlyFee}" data-vat="${p.vat}" data-total="${p.total}" data-next="${p.monthlyFee}"`), k + ' 선택기 값');
  }
  assert.ok(box.includes('<h2 id="payTitle">라이트 첫 달 바로 결제</h2>'));
  assert.ok(box.includes('>297,000원 결제하기</button>'));
  assert.ok(box.includes('data-product="light"'));
  assert.ok(box.includes('/refund.html'));
  assert.ok(box.includes('3~7영업일'));
  // 제공 내용: 선택기 패널 3개가 있고, /pricing 카드의 항목과 같다
  const pricing = fs.readFileSync(path.join(__dirname, '..', 'pricing', 'index.html'), 'utf8');
  for (const k of ['light', 'standard', 'premium']) assert.ok(box.includes(`inc-panel" data-plan="${k}"`), k + ' 제공 내용 패널');
  for (const line of ['매달 ChatGPT · Gemini · Perplexity 노출 측정(<b>6문항</b>) &amp; 월말 리포트 (문자 · 카카오톡)',
                      'AI 크롤러 허용 · Schema 구조화 데이터 &amp; 핵심 Q&amp;A 6~12문항 세팅',
                      '월 1회 최신 소식 · 질문 지속 반영', '원페이지 맞춤 디자인 채널 + 서브도메인 제공',
                      '매달 측정 <b>12문항</b> 확대 + <b>경쟁사 비교표</b> 포함', '<b>주 1회(월 4회)</b> 최신 소식 · 질문 반영',
                      '5페이지</b> 맞춤 채널 + <b>독립 도메인</b> 연결 지원', '<b>24시간 AI 상담 챗봇</b> 탑재',
                      '매달 측정 <b>24문항</b> 확대 + <b>경쟁사 5곳</b> 심층 비교 리포트',
                      '<b>주 2회(월 8회)</b> 최신 소식 반영 + <b>네이버 블로그용 원고 월 2건</b> 제공',
                      '<b>페이지 구성 · 수정 무제한</b>', '<b>1:1 전담 카카오톡 브리핑</b>']) {
    assert.ok(box.includes(line), 'checkout 제공 내용: ' + line);
    assert.ok(pricing.includes(line), 'pricing 포함 내역: ' + line);
  }
});

// 공개하지 않기로 한 문구 목록(이 파일도 배포에서 빠지지만, 글자 그대로 적어 두지 않는다)
const HIDDEN = new RegExp(Buffer.from('7LC966a9fOyEuCDqs7PquYzsp4B8M+qzsyDtlZzsoJV87L+g7Y+wfDE1MCwwMDDsm5A=', 'base64').toString('utf8'));
test('협의·할인 조건은 공개 페이지·문서에 없다', () => {
  const root = path.join(__dirname, '..');
  const files = ['index.html', 'why/index.html', 'examples/index.html', 'pricing/index.html', 'checkout/index.html', 'sample/index.html', 'faq/index.html', 'inquiry/index.html',
                 'pay/index.html', 'pay/success/index.html', 'pay/fail/index.html', 'llms.txt', 'sitemap.xml', 'assets/pay.20261231b.js'];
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
  // 스탠다드·프리미엄도 각자 서명된 주문번호를 만들고, 다른 상품으로 바꾸면 거부한다
  const std = P.newCatalogOrderId('standard'), prem = P.newCatalogOrderId('premium');
  assert.match(std, /^am-s-/); assert.match(prem, /^am-p-/);
  assert.equal(P.readCatalogOrderId(std).amount, 462000);
  assert.equal(P.readCatalogOrderId(prem).amount, 869000);
  assert.equal(P.readCatalogOrderId(prem.replace('am-p-', 'am-s-')), null);        // 프리미엄을 스탠다드로
  assert.equal(P.readCatalogOrderId(std.replace('am-s-', 'am-l-')), null);
});

test('승인: 브라우저가 보낸 금액이 주문과 다르면 토스를 부르지 않는다', async () => {
  const calls = [];
  const id = P.newCatalogOrderId('light');
  const out = await confirm({ paymentKey: 'pk', orderId: id, amount: 1000 }, { store: null, toss: tossOk(calls) });
  assert.equal(out.status, 400);
  assert.equal(out.body.code, 'AMOUNT_MISMATCH');
  assert.equal(calls.length, 0);
});

test('승인: 스탠다드·프리미엄도 서버 가격표 금액으로만 승인한다', async () => {
  for (const [plan, amount] of [['standard', 462000], ['premium', 869000]]) {
    const calls = [], store = memStore();
    const id = P.newCatalogOrderId(plan);
    assert.equal((await confirm({ paymentKey: 'pk', orderId: id, amount: amount - 1000 }, { store, toss: tossOk(calls) })).status, 400);   // 낮춰 부르면 거부
    assert.equal(calls.length, 0);
    const out = await confirm({ paymentKey: 'pk', orderId: id, amount }, { store, toss: tossOk(calls) });
    assert.equal(out.status, 200, plan);
    assert.equal(out.body.amount, amount, plan);
    assert.deepEqual(calls[0][1].body, { paymentKey: 'pk', orderId: id, amount }, plan);
    assert.equal((await store.getJSON(P.K.order(id))).status, 'paid', plan);
  }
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

test('/pricing 세 카드 모두 바로 결제 링크가 /checkout?plan=… 으로 가고, 상담 신청도 남아 있다', () => {
  const h = fs.readFileSync(path.join(__dirname, '..', 'pricing', 'index.html'), 'utf8');
  for (const [plan, label, consult, total] of [['light', '라이트', '라이트로 상담 신청', '297,000원'], ['standard', '스탠다드', '스탠다드로 상담 신청', '462,000원'], ['premium', '프리미엄', '프리미엄으로 상담 신청', '869,000원']]) {
    assert.ok(h.includes(`href="/checkout?plan=${plan}">바로 결제 · ${total}<small>(부가세 포함)</small></a>`), plan + ' 바로 결제');
    assert.ok(h.includes(`${consult}</a>`), plan + ' 상담 신청');
    assert.ok(h.includes(`href="/inquiry?plan=${label}"`), plan + ' 상담 링크');
  }
});

test('키는 코드에 없다', () => {
  const root = path.join(__dirname, '..');
  for (const f of ['api/_lib/pay.js', 'api/pay/order.js', 'api/pay/confirm.js', 'api/pay/link.js', 'assets/pay.20261231b.js', 'pricing/index.html', 'checkout/index.html', 'pay/index.html']) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/(test|live)_(ck|sk|gck|gsk)_[A-Za-z0-9]{8,}/.test(t), f);
  }
});
