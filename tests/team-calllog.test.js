// /team 콜메이트 통화 후 상담 이력 읽기 규칙(team/calllog.js) — `node --test tests/*.test.js`
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../team/calllog.js');

test('콜메이트 저장 형식(헤더 + · 줄)을 통화 카드로 나눈다', () => {
  const content = [
    '[AI 코칭 통화 · 재통화]',
    '· 원장님 부재, 내일 오전 재통화 약속',
    '· AI 검색에서 학원 이름이 안 나온다는 점에 관심 보임',
  ].join('\n');
  const p = C.parse(content);
  assert.equal(p.result, '재통화');
  assert.equal(p.summary, '원장님 부재, 내일 오전 재통화 약속');
  assert.deepEqual(p.rest, ['AI 검색에서 학원 이름이 안 나온다는 점에 관심 보임']);
  assert.equal(p.lines.length, 2);
  assert.equal(C.shortLabel(content), '통화 · 재통화');
});

test('결과 네 가지(관심·재통화·거절·부재)와 줄 앞 · 를 뺀다', () => {
  for (const r of ['관심', '재통화', '거절', '부재']) {
    const p = C.parse('[AI 코칭 통화 · ' + r + ']\n· 요약 한 줄\n· 둘째 줄');
    assert.equal(p.result, r);
    assert.deepEqual(p.lines, ['요약 한 줄', '둘째 줄']);
  }
  assert.deepEqual(C.parse('[AI 코칭 통화 · 관심]\n요약\n  ·  들여 쓴 줄').lines, ['요약', '들여 쓴 줄']);
});

test('헤더만 있고 본문이 없거나 줄이 비어도 무너지지 않는다', () => {
  const p = C.parse('[AI 코칭 통화 · 부재]\n');
  assert.equal(p.result, '부재');
  assert.equal(p.summary, '');
  assert.deepEqual(p.lines, []);
  assert.deepEqual(C.parse('[AI 코칭 통화 · 관심]\n· \n· \n').lines, []);
});

test('예전 평범한 상담 기록은 null — 화면은 글 그대로 보여 준다', () => {
  assert.equal(C.parse('원장님 부재, 내일 오전 재통화'), null);
  assert.equal(C.parse('전화 · [AI 코칭 통화] 아닌 메모'), null);
  assert.equal(C.parse('[AI 코칭 통화 · 잡담]\n· 요약'), null);
  assert.equal(C.parse(''), null);
  assert.equal(C.parse(null), null);
  assert.equal(C.shortLabel('평문 기록'), '');
});

test('/team 화면이 team/calllog.js 를 싣고 통화 카드·지난 통화·목록 짧은 표기를 쓴다', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'team', 'index.html'), 'utf8');
  assert.ok(html.includes('<script src="/team/calllog.js"></script>'));
  assert.ok(html.includes('callLogHtml'));
  assert.ok(html.includes('지난 통화'));
  assert.ok(html.includes("'통화 · '+lc.result"));
});
