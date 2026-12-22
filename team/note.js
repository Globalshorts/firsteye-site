// /team 업체 메모(lead.note) 읽기 규칙(2026-12-23) — 화면(team/index.html)과 테스트(tests/team-note.test.js)가 같이 쓴다.
// DB 는 그대로 두고, 메모 글 안의 '뱃지: / 아까운 점: / 찔릴 곳: / 첫 한 마디: / 참고: / 링크:' 줄만 화면에서 나눠 보여 준다.
// 이런 줄이 없는 자유 메모는 rest 로 그대로 돌려준다(예전 메모가 깨지지 않게).
(function (root) {
  'use strict';

  var KEYS = [
    ['badges', /^(?:뱃지|배지)$/],
    ['pain', /^(?:아까운\s*점|약점)$/],
    ['poke', /^(?:찔릴\s*곳|제안)$/],
    ['opener', /^첫\s*한\s*마디$/],
    ['ref', /^참고$/],
    ['link', /^링크$/]
  ];
  var KEY_LINE = /^\s*(?:[-*•]\s*)?([가-힣 ]{2,8}?)\s*[:：]\s*(.*)$/;
  var BAD = /❌|⚠|주의|의료광고법/;
  var GOOD = /✅/;

  function keyOf(label) {
    var name = String(label || '').trim();
    for (var i = 0; i < KEYS.length; i++) if (KEYS[i][1].test(name)) return KEYS[i][0];
    return '';
  }
  function tone(text) { return BAD.test(text) ? 'bad' : (GOOD.test(text) ? 'good' : ''); }
  function splitBadges(value) {
    return String(value || '').split(/\s*[|｜·]\s*|\s*,\s+/).map(function (t) { return t.trim(); })
      .filter(Boolean).map(function (t) { return { text: t, tone: tone(t) }; });
  }
  // http(s) 주소만 연다. 'example.com' 처럼 적힌 것은 https:// 를 붙인다. 그 밖(javascript: 등)은 버린다.
  function links(value) {
    var out = [];
    String(value || '').split(/[\s,|]+/).forEach(function (raw) {
      var t = raw.replace(/^[<(\[]+|[>)\].,]+$/g, '');
      if (!t) return;
      if (!/^https?:\/\//i.test(t)) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return;
        if (!/^[a-z0-9가-힣-]+(\.[a-z0-9가-힣-]+)+(\/\S*)?$/i.test(t)) return;
        t = 'https://' + t;
      }
      if (out.indexOf(t) < 0) out.push(t);
    });
    return out.slice(0, 3);
  }
  function unquote(text) { return String(text || '').trim().replace(/^["'“”‘’「『]+|["'“”‘’」』]+$/g, '').trim(); }

  function parseNote(note) {
    var out = { structured: false, badges: [], pain: '', poke: '', opener: '', ref: '', links: [], rest: '', summary: '' };
    var buf = { badges: [], pain: [], poke: [], opener: [], ref: [], link: [] }, rest = [], cur = '';
    String(note || '').replace(/\r\n?/g, '\n').split('\n').forEach(function (line) {
      var m = line.match(KEY_LINE), key = m ? keyOf(m[1]) : '';
      if (key) { cur = key; out.structured = true; if (m[2].trim()) buf[key].push(m[2].trim()); return; }
      if (!line.trim()) { cur = ''; if (rest.length && rest[rest.length - 1] !== '') rest.push(''); return; }
      if (cur) buf[cur].push(line.trim()); else rest.push(line.replace(/\s+$/, ''));
    });
    out.badges = splitBadges(buf.badges.join(' | '));
    out.pain = buf.pain.join('\n');
    out.poke = buf.poke.join('\n');
    out.opener = unquote(buf.opener.join(' '));
    out.ref = buf.ref.join('\n');
    out.links = links(buf.link.join(' '));
    while (rest.length && rest[rest.length - 1] === '') rest.pop();
    out.rest = rest.join('\n');
    var first = out.rest.split('\n').filter(function (l) { return l.trim(); })[0] || '';
    out.summary = (out.pain || first || out.poke || out.opener || '').split('\n')[0].trim();
    return out;
  }

  var api = { parseNote: parseNote, badgeTone: tone };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TeamNote = api;
})(typeof window !== 'undefined' ? window : this);
