// /team 콜메이트 통화 후 상담 이력(content) 읽기 규칙(2026-12-31) — 화면(team/index.html)과 테스트가 같이 쓴다.
// callmate.js 가 저장하는 '[AI 코칭 통화 · 관심|재통화|거절|부재]' 헤더 + '· ' 줄을 한 장의 '통화 카드'로 나눠 보여 준다.
// 헤더가 없는 평범한 상담 기록은 null — 화면은 예전처럼 글 그대로 보여 준다. DB·서버 변경 없음.
(function (root) {
  'use strict';

  var HEAD = /^\s*\[AI\s*코칭\s*통화\s*[·•・]?\s*(관심|재통화|거절|부재)\s*\]\s*\n?/;
  var BULLET = /^\s*[·•・]\s*/;

  function parse(content) {
    var s = String(content == null ? '' : content).replace(/\r\n?/g, '\n');
    var m = s.match(HEAD);
    if (!m) return null;
    var lines = s.slice(m[0].length).split('\n')
      .map(function (l) { return l.replace(BULLET, '').trim(); })
      .filter(function (l) { return !!l; });
    return { result: m[1], lines: lines, summary: lines[0] || '', rest: lines.slice(1) };
  }

  // 목록 카드 최근 이력 줄에 쓰는 짧은 표기: '통화 · 재통화'
  function shortLabel(content) {
    var p = parse(content);
    return p ? ('통화 · ' + p.result) : '';
  }

  var api = { parse: parse, shortLabel: shortLabel };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TeamCallLog = api;
})(typeof window !== 'undefined' ? window : this);
