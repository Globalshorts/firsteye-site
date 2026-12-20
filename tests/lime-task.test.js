// api/lime-task.js 계약 확인 — `node --test tests/` (Node 22+ 내장 test runner, 의존성 없음)
// 서울 서버·Vercel 없이 fetch 를 가짜로 바꿔 검증한다.
const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/lime-task.js');

const KEY = 'lime-key-for-test';
const SERVER_SECRET = 'server-secret-for-test';
const COLLECT = 'http://158.247.226.251:8787/aeo/collect';

function setEnv(extra) {
  process.env.LIME_TASK_KEY = KEY;
  process.env.AEO_COLLECT_URL = COLLECT;
  process.env.AEO_TRACK_SECRET = SERVER_SECRET;
  Object.assign(process.env, extra || {});
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; return this; },
  };
}

const forwarded = [];
global.fetch = async (url, opts) => {
  forwarded.push({ url, opts, body: JSON.parse(opts.body) });
  const next = global.fetch.next || { status: 200, body: { ok: true, id: 7, status: 'pending', mode: 'auto' } };
  return { status: next.status, text: async () => (typeof next.body === 'string' ? next.body : JSON.stringify(next.body)) };
};

function post(body, headers, method) {
  const res = mockRes();
  return handler(
    { method: method || 'POST', headers: Object.assign({ 'x-lime-key': KEY, 'x-forwarded-for': '1.1.1.1' }, headers || {}), body },
    res
  ).then(() => res);
}

test('POST 는 검증한 지시서를 /aeo/lime/task 로 넘기고 서버 응답을 그대로 돌려준다', async () => {
  setEnv(); forwarded.length = 0; global.fetch.next = null;
  const res = await post({ title: 'FAQ 보강', instruction: '## 지시\nFAQ 3개 추가', mode: 'auto', ref: '2026-12-20-1' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.deepEqual(res.body, { ok: true, id: 7, status: 'pending', mode: 'auto' });
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].url, COLLECT.replace('/aeo/collect', '/aeo/lime/task'));
  assert.equal(forwarded[0].opts.method, 'POST');
  assert.equal(forwarded[0].opts.headers['X-AEO-Secret'], SERVER_SECRET);
  assert.notEqual(forwarded[0].opts.headers['X-Lime-Key'], KEY); // 레몬 키는 서울 서버로 나가지 않는다
  assert.deepEqual(forwarded[0].body, {
    site: 'sebaeum.com', title: 'FAQ 보강', instruction: '## 지시\nFAQ 3개 추가', mode: 'auto', ref: '2026-12-20-1',
  });
});

test('POST 가 아니면 405, 키가 틀리면 401, 키 설정이 없으면 503', async () => {
  setEnv(); forwarded.length = 0;
  const get = await post({}, {}, 'GET');
  assert.equal(get.statusCode, 405);
  assert.equal(get.headers.allow, 'POST');

  const wrong = await post({ title: 't', instruction: 'i', mode: 'auto' }, { 'x-lime-key': 'nope' });
  assert.equal(wrong.statusCode, 401);
  const none = await post({ title: 't', instruction: 'i', mode: 'auto' }, { 'x-lime-key': '' });
  assert.equal(none.statusCode, 401);

  setEnv({ LIME_TASK_KEY: '' });
  const off = await post({ title: 't', instruction: 'i', mode: 'auto' });
  assert.equal(off.statusCode, 503);
  assert.equal(forwarded.length, 0);
  setEnv();
});

test('본문 검증: 필수값·mode·site·크기', async () => {
  setEnv(); forwarded.length = 0;
  const noTitle = await post({ instruction: 'i', mode: 'auto' });
  assert.equal(noTitle.statusCode, 400);
  const noInstruction = await post({ title: 't', mode: 'auto' });
  assert.equal(noInstruction.statusCode, 400);
  const badMode = await post({ title: 't', instruction: 'i', mode: 'maybe' });
  assert.equal(badMode.statusCode, 400);
  const badSite = await post({ site: '../etc', title: 't', instruction: 'i', mode: 'auto' });
  assert.equal(badSite.statusCode, 400);
  const bigInstruction = await post({ title: 't', instruction: '가'.repeat(11000), mode: 'auto' }); // 33KB
  assert.equal(bigInstruction.statusCode, 413);
  const longTitle = await post({ title: 'x'.repeat(201), instruction: 'i', mode: 'auto' });
  assert.equal(longTitle.statusCode, 400);
  const bigBody = await post('{"title":"' + 'a'.repeat(70 * 1024) + '"}', { 'content-length': String(70 * 1024) });
  assert.equal(bigBody.statusCode, 413);
  assert.equal(forwarded.length, 0);
});

test('서울 서버 오류 상태·JSON 은 그대로 돌려주고, 연결 실패·깨진 응답은 502', async () => {
  setEnv(); forwarded.length = 0;
  global.fetch.next = { status: 400, body: { ok: false, error: 'title 이 비었습니다' } };
  const rejected = await post({ title: 't', instruction: 'i', mode: 'approve' });
  assert.equal(rejected.statusCode, 400);
  assert.deepEqual(rejected.body, { ok: false, error: 'title 이 비었습니다' });

  global.fetch.next = { status: 200, body: 'not json' };
  const broken = await post({ title: 't', instruction: 'i', mode: 'auto' });
  assert.equal(broken.statusCode, 502);

  const realFetch = global.fetch;
  global.fetch = async () => { throw new Error('ECONNREFUSED'); };
  const fail = await post({ title: 't', instruction: 'i', mode: 'auto' });
  assert.equal(fail.statusCode, 502);
  global.fetch = realFetch;
  global.fetch.next = null;
});

test('IP 당 분당 60회를 넘으면 429', async () => {
  setEnv(); forwarded.length = 0; global.fetch.next = null;
  let last;
  for (let i = 0; i < 61; i += 1) last = await post({ title: 't', instruction: 'i', mode: 'auto' }, { 'x-forwarded-for': '7.7.7.7' });
  assert.equal(last.statusCode, 429);
  assert.equal(forwarded.length, 60);
});
