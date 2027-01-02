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

  // ---------------------------------------------------------------- 동네(동·읍·면) 자동 추출 (2027-01-02b)
  //  AI 진단표의 '동네' 칸을 메모(note)·지역(region) 글에서 채운다.
  //  2027-01-02 버그: 메모 "AI가 '세종 미용실'을 물으면 다른 곳만 답함" 의 '물으면'을 '~면'(전의면 같은 행정구역)으로
  //  잘못 읽어 '세종 물으면'이 됐다. 규칙:
  //   · '~으면/라면/다면/이면/거면/자면/냐면/르면/러면' 어미는 행정구역이 아니다 — 절대 동네로 읽지 않는다.
  //   · 어미만으로 구분되지 않는 활용형(가면·오면·보면·하면·되면·주면·크면…, '물어보면'의 '보면')과
  //     일반 명사(행동·운동·활동·이동…)는 방어 목록으로 막는다.
  //   · 동네 이름은 2~4글자만 인정한다(5글자 이상은 문장 일부로 본다).
  //   · '주소:·위치:·지역:·소재:·동네:' 구문과 괄호 '(갈마동)' → 따옴표 밖 → 따옴표 안 질문 순으로 본다.
  var AREA_SUFFIX = /(?:동|읍|면)$/;
  var AREA_VERB_END = /(?:으면|라면|다면|이면|니면|거면|자면|냐면|르면|러면|시면|리면)$/;      // '물으면·찾으면·거르면·그러면·아니면·왜냐면·있으시면·올리면…'
  var AREA_VERB_STEM = /(?:가|오|보|하|쓰|열|크|나|지|켜|꺼|봐|와|대|되|두|퍼|트|걸|뜨)면$/;  // '가면·보면·하면·되면·크면·열면·물어보면·전화 걸면…'
  // '사면·주면·치면'은 '엄사면·성주면·대치면' 같은 3글자 지명과 겹쳐서, 두 글자 이상 앞말이 붙은 활용형만 막는다(가르치면·도와주면…)
  var AREA_VERB_LONG = /[가-힣]{2,}(?:사|주|치)면$/;
  var AREA_BLOCK = {};
  ['행동', '활동', '운동', '노동', '아동', '변동', '감동', '자동', '공동', '가동', '발동', '작동', '구동', '유동', '이동', '소동', '협동', '부동', '진동',
   '전면', '후면', '측면', '표면', '외면', '내면', '화면', '장면', '단면', '평면', '연동',
   '냉면', '쫄면', '비빔면', '짜장면',
   '사면', '주면', '치면', '해주면'].forEach(function (w) { AREA_BLOCK[w] = true; });
  // 앞: 한글 경계 / 가운데: 동·읍·면 이름 / 뒤: 조사(에서·에·은…) 허용 + 경계
  var AREA_TOKEN = /(?:^|[^가-힣])([가-힣]{1,6}(?:동|읍|면))(?:에서|에는|에도|에선|으로|이랑|까지|부터|보다|처럼|과|와|은|는|이|가|을|를|에|로|도|만|의|랑|쯤)?(?=[\s,.)\]"'”’|/·~:]|$)/g;
  var AREA_QUOTED = /"[^"\n]*"|'[^'\n]*'|“[^”\n]*”|‘[^’\n]*’|「[^」\n]*」|『[^』\n]*』/g;

  // 후보 한 토큰이 진짜 행정구역(동·읍·면) 이름인지 판정한다. 아니면 ''.
  function areaName(cand) {
    var c = String(cand || '');
    if (c.length < 2 || c.length > 4) return '';               // 동네 이름은 2~4글자
    if (!AREA_SUFFIX.test(c)) return '';
    if (AREA_VERB_END.test(c) || AREA_VERB_STEM.test(c) || AREA_VERB_LONG.test(c)) return '';   // 물으면·찾으면·가면·하면… 절대 아님
    if (AREA_BLOCK[c]) return '';                               // 행동·운동·전면…
    return c;
  }
  // 글 안의 동·읍·면 토큰을 차례로 훑어 첫 번째 '진짜' 동네를 돌려준다.
  function firstArea(text) {
    AREA_TOKEN.lastIndex = 0;
    var s = String(text || ''), m;
    while ((m = AREA_TOKEN.exec(s))) {
      var c = areaName(m[1]);
      if (c) return c;
    }
    return '';
  }
  // 주소·위치를 밝힌 구문('주소 세종특별자치시 …', '위치: …', '동네: …')과 괄호 '(갈마동)'을 먼저 본다.
  function areaFromContext(text) {
    var s = String(text || ''), m;
    var KEY = /(?:^|[^가-힣])(?:주소|위치|지역|소재지?|동네)\s*[:：]?\s*([^\n|;]{1,48})/g;
    while ((m = KEY.exec(s))) {
      var c = firstArea(m[1]);
      if (c) return c;
    }
    var PAREN = /[(\[（【]\s*([가-힣]{1,6}(?:동|읍|면))\s*[)\]）】]/g;
    while ((m = PAREN.exec(s))) {
      c = areaName(m[1]);
      if (c) return c;
    }
    return '';
  }
  // 메모에서 동네 하나 — 없으면 ''(빈 문자열).
  function dongFromNote(note) {
    var s = String(note || '');
    return areaFromContext(s) || firstArea(s.replace(AREA_QUOTED, ' ')) || firstArea(s);
  }
  // 지역이 '대전 동구'처럼 넓을 때 메모·주소의 세부 상권(랜드마크) — 서버 crm_audit._AREA_LANDMARKS 와 같은 목록.
  var AREA_LANDMARKS = ['대청호', '신탄진', '유성온천', '대전역', '은행동', '으능정이', '엑스포', '오월드', '한밭수목원',
    '보문산', '식장산', '장태산', '계룡산', '대둔산', '속리산', '성심당', '테미공원', '정부청사', '둔산', '세종호수공원', '조치원'];
  function landmarkFrom(text) {
    var s = String(text || '');
    for (var i = 0; i < AREA_LANDMARKS.length; i++) if (s.indexOf(AREA_LANDMARKS[i]) >= 0) return AREA_LANDMARKS[i];
    return '';
  }
  // '대전광역시 서구 둔산동' → '대전 둔산동' · '세종특별자치시' + 메모 '도움동' → '세종 도움동'
  // 지역에 동·읍·면이 없으면 메모 → 주소 순으로 동네를 붙이고('대전 서구' + '(갈마동)' → '대전 서구 갈마동'),
  // 동도 없으면 메모·주소의 상권 랜드마크를 붙인다('대전 동구' + '대청호' → '대전 동구 대청호'). 지역도 비면 그 값만.
  // 서버 crm_audit.neighborhood_from(region, note, address) 과 같은 결과.
  function neighborhoodFrom(region, note, address) {
    var w = String(region || '').trim().split(/\s+/).filter(Boolean);
    var extra = String(note || '') + ' ' + String(address || '');
    if (!w.length) return dongFromNote(note) || dongFromNote(address) || landmarkFrom(extra);
    var city = w[0].replace(/(특별자치시|특별자치도|광역시|특별시|시)$/, '') || w[0];
    for (var i = w.length - 1; i >= 1; i--) {
      var word = w[i];
      if (AREA_SUFFIX.test(word)) {
        if (areaName(word)) return city + ' ' + word;             // '도움동·전의면·조치원읍' — 활용형이면 건너뛴다
      } else if (/^[가-힣0-9]{1,4}(?:리|가)$/.test(word)) {
        return city + ' ' + word;                                 // '신촌리·종로1가'
      }
    }
    var base = [city].concat(w.slice(1, 2)).join(' ');
    var nd = dongFromNote(note) || dongFromNote(address);
    if (nd) return base + ' ' + nd;
    var lm = landmarkFrom(extra);
    return lm ? base + ' ' + lm : base;
  }

  var api = { parseNote: parseNote, badgeTone: tone, areaName: areaName, dongFromNote: dongFromNote, neighborhoodFrom: neighborhoodFrom, landmarkFrom: landmarkFrom };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TeamNote = api;
})(typeof window !== 'undefined' ? window : this);
