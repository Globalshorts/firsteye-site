// 팀 결제 링크(api/team/pay-link) — `node --test tests/*.test.js`
// /team 결제 링크 모달이 부르는 서버 발급 경로: 팀 토큰이 없거나 틀리면 401, 유효하면 부가세 포함 금액으로
// 링크를 만들어 Upstash Redis(pay:link:{token})에 저장한다. PAY_ADMIN_KEY·관리자 키는 쓰지 않는다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const P = require('../api/_lib/pay');
const teamPay = require('../api/team/pay-link');
const link = require('../api/pay/link');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

function memStore() {
  const m = new Map(), ttls = new Map();
  return {
    m, ttls,
    async getJSON(k) { return m.has(k) ? JSON.parse(m.get(k)) : null; },
    async setJSON(k, v, ttl) { m.set(k, JSON.stringify(v)); ttls.set(k, ttl); return 'OK'; },
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async del(k) { m.delete(k); return 1; },
  };
}
function fakeRes() {
  return {
    statusCode: 0, body: null, headers: {},
    setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(o) { this.body = o; return this; },
  };
}
let ipN = 0;
function req(over) {
  ipN += 1;
  const base = {
    method: 'POST',
    headers: { 'x-forwarded-for': `198.51.100.${ipN}`, 'x-team-token': 'tok-ok' },
    body: { company: '시험한의원', phone: '042-123-4567', product: 'light', amount: 297000, expiresDays: 7 },
  };
  const o = Object.assign({}, base, over || {});
  o.headers = Object.assign({}, base.headers, (over && over.headers) || {});
  return o;
}
const verifyOk = async (t) => (t === 'tok-ok'
  ? { ok: true, member: { id: 1, name: '승호', role: 'admin', active: true } }
  : { ok: false, status: 401, error: 'unauthorized' });

test('인증 없는 요청은 401 — 토큰이 없으면 인증 확인도 하지 않는다', async () => {
  const store = memStore();
  let called = 0;
  const verify = async () => { called += 1; return { ok: true, member: { name: '승호' } }; };
  const res = fakeRes();
  await teamPay.handle(req({ headers: { 'x-team-token': '' } }), res, { store, verify });
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.ok, false);
  assert.equal(called, 0);
  assert.equal(store.m.size, 0);

  const res2 = fakeRes();
  await teamPay.handle(req({ headers: { 'x-team-token': 'wrong-token' } }), res2, { store, verify: verifyOk });
  assert.equal(res2.statusCode, 401);
  assert.equal(store.m.size, 0);
});

test('팀 토큰이 유효하면 부가세 포함 금액으로 링크를 만들어 https://aeomate.kr/pay?t=… 를 돌려준다', async () => {
  const store = memStore();
  const before = Date.now();
  const res = fakeRes();
  await teamPay.handle(req(), res, { store, verify: verifyOk });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.ok, true);
  assert.match(res.body.url, /^https:\/\/aeomate\.kr\/pay\?t=[A-Za-z0-9_-]{20,80}$/);
  assert.equal(res.body.url, `https://aeomate.kr/pay?t=${res.body.token}`);
  assert.equal(res.body.total, 297000);
  assert.equal(res.body.orderName, '에오메이트 라이트 첫 달');
  // 저장된 링크는 기존 개별 결제 링크와 같은 모양(pay:link:{token}) — /pay?t=토큰 페이지가 그대로 읽는다
  const saved = await store.getJSON(P.K.link(res.body.token));
  assert.ok(saved, 'redis 에 저장됨');
  assert.equal(saved.customer, '시험한의원');
  assert.equal(saved.phone, '0421234567');
  assert.equal(saved.plan, 'light');
  assert.equal(saved.status, 'open');
  assert.equal(saved.total, 297000);
  assert.equal(saved.setupFee, 270000);
  assert.equal(saved.vat, 27000);
  assert.equal(saved.supply + saved.vat, saved.total);
  assert.equal(saved.totalOnly, true);
  assert.match(saved.memo, /팀 결제 링크/);
  assert.equal(saved.expiresAt, res.body.expiresAt);
  const days = (Date.parse(saved.expiresAt) - before) / 86400000;
  assert.ok(days > 6.99 && days < 7.01, String(days));
  assert.equal(store.ttls.get(P.K.link(res.body.token)), 7 * 86400 + 86400);
  // 공개 뷰는 /pay 페이지가 쓰는 값 — totalOnly 로 '상품 금액/부가세' 표시
  const view = link.publicView(saved);
  assert.equal(view.total, 297000);
  assert.equal(view.totalOnly, true);
  assert.equal(view.status, 'open');
  // 로그·응답에 관리자 키나 저장소 토큰이 없다
  assert.ok(!JSON.stringify(res.body).includes('PAY_ADMIN_KEY'));
});

test('부가세 포함 금액을 직접 넣으면 금액이 그대로 최종 결제액이 된다 (반올림 1원 포함)', async () => {
  for (const [amount, supply] of [[200000, 181818], [1006, 915], [1000, 909], [869000, 790000]]) {
    const store = memStore();
    const res = fakeRes();
    await teamPay.handle(req({ body: { company: '시험업체', phone: '010-1234-5678', product: 'custom', amount, expiresDays: 3 } }), res, { store, verify: verifyOk });
    assert.equal(res.statusCode, 200, amount + ' ' + JSON.stringify(res.body));
    const saved = await store.getJSON(P.K.link(res.body.token));
    assert.equal(saved.total, amount, String(amount));
    assert.equal(saved.supply, supply, String(amount));
    assert.equal(saved.supply + saved.vat, saved.total);
    assert.equal(saved.orderName, '에오메이트 맞춤 첫 달');
  }
});

test('입력 검증 — 업체명·연락처·상품·금액(1,000원 이상, 1억 이하)', async () => {
  const bad = [
    [{ company: '' }, 400, '업체명'],
    [{ company: '   ' }, 400, '업체명'],
    [{ phone: '' }, 400, '연락처'],
    [{ phone: '1234' }, 400, '연락처'],
    [{ product: 'nope' }, 400, '상품'],
    [{ amount: 999 }, 400, '1,000원'],
    [{ amount: 0 }, 400, '1,000원'],
    [{ amount: -5000 }, 400, '1,000원'],
    [{ amount: 'abc' }, 400, '1,000원'],
    [{ amount: 100000001 }, 400, '너무 큽니다'],
    [{ amount: 1500.5 }, 400, '1,000원'],
  ];
  for (const [patch, code, text] of bad) {
    const store = memStore();
    const res = fakeRes();
    await teamPay.handle(req({ body: Object.assign({ company: '시험한의원', phone: '042-123-4567', product: 'light', amount: 297000 }, patch) }), res, { store, verify: verifyOk });
    assert.equal(res.statusCode, code, JSON.stringify(patch));
    assert.ok(res.body.error.includes(text), JSON.stringify(patch) + ' → ' + res.body.error);
    assert.equal(store.m.size, 0, JSON.stringify(patch) + ' 는 저장되지 않는다');
  }
  // 숫자 문자열("297,000")은 받는다
  const store = memStore(), res = fakeRes();
  await teamPay.handle(req({ body: { company: '시험한의원', phone: '042-123-4567', product: 'light', amount: '297,000' } }), res, { store, verify: verifyOk });
  assert.equal(res.statusCode, 200);
});

test('만료 기간은 1~30일로 묶고 기본 7일, 메서드·저장소가 어긋나면 거부한다', async () => {
  const span = async (body) => {
    const res = fakeRes();
    const t0 = Date.now();
    await teamPay.handle(req({ body: Object.assign({ company: '시험한의원', phone: '042-123-4567', product: 'light', amount: 297000 }, body) }), res, { store: memStore(), verify: verifyOk });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    return Math.round((Date.parse(res.body.expiresAt) - t0) / 86400000);
  };
  assert.equal(await span({ expiresDays: 99 }), 30);
  assert.equal(await span({ expiresDays: 1 }), 1);
  assert.equal(await span({ expiresDays: '3' }), 3);
  assert.equal(await span({}), 7);

  const res405 = fakeRes();
  await teamPay.handle(req({ method: 'GET' }), res405, { store: memStore(), verify: verifyOk });
  assert.equal(res405.statusCode, 405);

  const res503 = fakeRes();
  await teamPay.handle(req(), res503, { store: null, verify: verifyOk });
  assert.equal(res503.statusCode, 503);

  const res502 = fakeRes();
  const broken = { async setJSON() { throw new Error('down'); } };
  await teamPay.handle(req(), res502, { store: broken, verify: verifyOk });
  assert.equal(res502.statusCode, 502);
});

test('verifyTeamToken: 서울 CRM 서버 /aeo/crm/me 로 X-AEO-Secret·X-Team-Token 을 붙여 확인한다', async () => {
  const oldUrl = process.env.AEO_COLLECT_URL, oldSecret = process.env.AEO_TRACK_SECRET;
  process.env.AEO_COLLECT_URL = 'http://198.51.100.10:8787/aeo/collect';
  process.env.AEO_TRACK_SECRET = 'test-secret-value';
  try {
    const calls = [];
    const okFetch = async (url, opt) => { calls.push([url, opt]); return { ok: true, status: 200, async json() { return { ok: true, member: { id: 2, name: '혜민', role: 'member', active: true } }; } }; };
    const ok = await teamPay.verifyTeamToken('tok-ok', okFetch);
    assert.equal(ok.ok, true);
    assert.equal(ok.member.name, '혜민');
    assert.equal(calls[0][0], 'http://198.51.100.10:8787/aeo/crm/me');
    assert.equal(calls[0][1].headers['X-AEO-Secret'], 'test-secret-value');
    assert.equal(calls[0][1].headers['X-Team-Token'], 'tok-ok');

    const noFetch = async () => ({ ok: false, status: 401, async json() { return { ok: false, error: 'login' }; } });
    assert.equal((await teamPay.verifyTeamToken('bad', noFetch)).status, 401);

    const downFetch = async () => { throw new Error('timeout'); };
    assert.equal((await teamPay.verifyTeamToken('tok-ok', downFetch)).status, 502);

    const inactiveFetch = async () => ({ ok: true, status: 200, async json() { return { ok: true, member: { name: '퇴사자', active: false } }; } });
    assert.equal((await teamPay.verifyTeamToken('tok-ok', inactiveFetch)).status, 401);
  } finally {
    if (oldUrl === undefined) delete process.env.AEO_COLLECT_URL; else process.env.AEO_COLLECT_URL = oldUrl;
    if (oldSecret === undefined) delete process.env.AEO_TRACK_SECRET; else process.env.AEO_TRACK_SECRET = oldSecret;
  }
});

test('기존 개별 결제 링크(관리자 키 발급)의 금액 계산은 그대로다', () => {
  const l = link.build({ customer: '기존업체', plan: 'standard', discount: 50000, expiresInDays: 3 }, Date.now());
  assert.equal(l.total, 407000);
  assert.equal(l.totalOnly, undefined);
  assert.equal(link.publicView(l).totalOnly, false);
});

test('/team 결제 링크 버튼·모달·스크립트에 비밀값이 없고, 정가 미리 채우기가 서버 가격표와 같다', () => {
  const html = read('team/index.html');
  // 상단 작은 버튼 하나 + 모달 하나 + 매장 상세의 작은 액션
  assert.ok(html.includes('id="payLinkBtn"') && html.includes('>결제 링크</button>'));
  assert.ok(html.includes('id="payModal"'));
  assert.ok(html.includes('id="payOpen"'));
  assert.ok(html.includes('id="payCopy"') && html.includes("b.textContent='복사됨'"));
  for (const id of ['payCompany', 'payPhone', 'payProduct', 'payAmount', 'payDays', 'paySubmit', 'payResult', 'payUrl', 'payErr']) assert.ok(html.includes(`id="${id}"`), id);
  // 인증은 팀 토큰 헤더로만 — 서버 엔드포인트를 부른다
  assert.ok(html.includes("fetch('/api/team/pay-link'"));
  assert.ok(html.includes("'X-Team-Token':S.token"));
  // 모달의 플랜 이름
  for (const label of ['라이트', '스탠다드', '프리미엄', '직접 입력']) assert.ok(html.includes(`>${label}</option>`), label);
  // 관리자 키·서버 시크릿이 브라우저 코드 어디에도 없다
  for (const f of ['team/index.html', 'pay/index.html']) assert.ok(!/PAY_ADMIN_KEY|X-Pay-Admin-Key|x-pay-admin-key/i.test(read(f)), f + ' 에 관리자 키 없음');
  // 서버 엔드포인트는 관리자 키를 읽지 않는다(팀 토큰 인증만) — 시크릿 하드코딩도 없다
  const api = read('api/team/pay-link.js');
  assert.ok(!/process\.env\.PAY_ADMIN_KEY|x-pay-admin-key/i.test(api), '관리자 키를 읽지 않는다');
  assert.ok(!/KV_REST_API_TOKEN\s*[:=]\s*['"][^'"]+/.test(api) && !/AEO_TRACK_SECRET\s*[:=]\s*['"][A-Za-z0-9]/.test(api), '비밀값 하드코딩 없음');
  // 미리 채우는 정가(부가세 포함)가 서버 가격표와 같다
  const m = /var PAY_LIST=\{light:(\d+),standard:(\d+),premium:(\d+)\}/.exec(html);
  assert.ok(m, 'PAY_LIST');
  assert.deepEqual([Number(m[1]), Number(m[2]), Number(m[3])], ['light', 'standard', 'premium'].map((k) => P.product(k).total));
  // /pay 페이지는 totalOnly 링크에서 '상품 금액/부가세'로 표시한다
  assert.ok(read('pay/index.html').includes('if(l.totalOnly)'));
});
