// /team 업체 메모 읽기 규칙(team/note.js) — `node --test tests/*.test.js`
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../team/note.js');

test('소제목 줄을 나눠 읽는다', () => {
  const p = N.parseNote([
    '뱃지: 홈페이지 ❌ | 블로그 ✅ | 리뷰 124 (5.0) | 의료광고법',
    '아까운 점: 리뷰는 많은데 AI 추천에 이름이 없음',
    '찔릴 곳: 근처 치과 추천 질문에 경쟁 치과만 나옴',
    '첫 한 마디: "원장님, 방금 AI에 물어봤는데 이름이 안 나오더라고요"',
    '참고: 점심 12~14시 통화 피하기',
    '링크: https://example.com/clinic',
  ].join('\n'));
  assert.equal(p.structured, true);
  assert.deepEqual(p.badges.map(b => [b.text, b.tone]), [['홈페이지 ❌', 'bad'], ['블로그 ✅', 'good'], ['리뷰 124 (5.0)', ''], ['의료광고법', 'bad']]);
  assert.equal(p.pain, '리뷰는 많은데 AI 추천에 이름이 없음');
  assert.equal(p.poke, '근처 치과 추천 질문에 경쟁 치과만 나옴');
  assert.equal(p.opener, '원장님, 방금 AI에 물어봤는데 이름이 안 나오더라고요');
  assert.equal(p.ref, '점심 12~14시 통화 피하기');
  assert.deepEqual(p.links, ['https://example.com/clinic']);
  assert.equal(p.summary, p.pain);
  assert.equal(p.rest, '');
});

test('예전 키(약점·제안)와 가운데점 뱃지, 여러 줄 본문', () => {
  const p = N.parseNote('배지: 홈페이지 없음 · 주의 업종\n약점: 첫 줄\n둘째 줄\n\n제안: 공식 안내 페이지\n\n그냥 적어 둔 메모');
  assert.deepEqual(p.badges.map(b => b.tone), ['', 'bad']);
  assert.equal(p.pain, '첫 줄\n둘째 줄');
  assert.equal(p.poke, '공식 안내 페이지');
  assert.equal(p.rest, '그냥 적어 둔 메모');
  assert.equal(p.summary, '첫 줄');
});

test('자유 메모는 그대로 돌려준다', () => {
  const note = '원장님 오전에만 통화 가능\n시간: 10시 이후\n주차 불편';
  const p = N.parseNote(note);
  assert.equal(p.structured, false);
  assert.equal(p.rest, note);
  assert.equal(p.summary, '원장님 오전에만 통화 가능');
  assert.deepEqual(N.parseNote(''), { structured: false, badges: [], pain: '', poke: '', opener: '', ref: '', links: [], rest: '', summary: '' });
  assert.equal(N.parseNote(null).rest, '');
});

test('링크는 http(s)만 — 도메인만 적으면 https 를 붙이고 위험한 주소는 버린다', () => {
  assert.deepEqual(N.parseNote('링크: example.co.kr/menu').links, ['https://example.co.kr/menu']);
  assert.deepEqual(N.parseNote('링크: javascript:alert(1)').links, []);
  assert.deepEqual(N.parseNote('링크: 홈페이지 없음').links, []);
  assert.deepEqual(N.parseNote('링크: http://a.com, https://b.com').links, ['http://a.com', 'https://b.com']);
});
