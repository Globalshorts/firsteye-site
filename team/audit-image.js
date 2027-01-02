// /team AI 무료 진단표 v2(2027-01-03) — 업종별 4질문 × AI 3곳 매트릭스(우선추천·언급·미노출) · 친근한 카톡 멘트 · Canvas PNG 저장.
// - questionSet(name, neighborhood, category): 서버 crm_audit.question_set() 과 같은 규칙의 4질문 미리보기(발견형 3 + 상호조회 1).
// - buildCardModel(a): 서버 team_view/public 응답(새 matrix 스키마, 옛 질문 2개 레코드도 방어) → 화면·카톡·이미지가 함께 쓰는 모델.
// - buildFriendlyKakaoCopy(a): 서버 crm_audit.kakao_copy() 와 같은 문장의 친근한 카톡 멘트(3~5줄).
// - renderAuditCard(a): 순수 Canvas 2D, 1000px 폭 모바일 세로 PNG(번트 오렌지 #C84323 · 아이보리 #F7F3EA · 먹색 #1C1917 · Pretendard).
//   질문 4개 × AI 3곳 표(우선추천=채운 번트 오렌지 / 언급=연한 피치 / 미노출=연한 스톤), 상단 요약(우선추천·언급·미노출),
//   질문별 대신 추천된 곳 칩, 상호조회에서 AI가 아직 모르는 정보(gaps) 칩. 연락처·메모·주소 등 개인 정보는 쓰지 않는다.
// - saveAuditImage(a, toast): toBlob → 공유 시트(navigator.canShare) 우선 → 다운로드 → iOS/실패 시 <img> 미리보기('길게 눌러 사진에 저장').
(function (root) {
  'use strict';

  var FONT = '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';
  var W = 1000;
  var COL = {
    bg: '#F7F3EA', card: '#FFFFFF', ink: '#1C1917', navy: '#2B1812', sub: '#63574F', muted: '#8A7A6E', light: '#A8A29E',
    brand: '#C84323', brandDeep: '#A9351A', brandSoft: '#FFF9F0', brandLine: '#E3B49E',
    line: '#E9E2D6', chip: '#FAF6EE', rowSoft: '#FBF8F3', green: '#2B6A4C', greenBg: '#E7F4ED', red: '#9A3B34', redBg: '#FCEBEA',
    peach: '#FBE9E3', peachInk: '#9A3412', stone: '#F1EFEA', stoneInk: '#78716C', compBg: '#FBEDE4'
  };
  var ENGINE_DEFAULT = { chatgpt: 'ChatGPT', gemini: 'Gemini', perplexity: 'Perplexity' };
  var STATUS_LABEL = { top: '우선추천', mentioned: '언급', none: '미노출' };
  var LOOKUP_LABEL = { exact: '정확', partial: '부분', none: '미인식' };

  function font(weight, size) { return weight + ' ' + size + 'px ' + FONT; }
  function textOr(v) { return v == null ? '' : String(v).trim(); }
  function unique(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) if (list[i] && out.indexOf(list[i]) < 0) out.push(list[i]);
    return out;
  }

  // 받침에 맞춰 조사를 고른다: josa('음악학원','이','가') → '이', josa('아도니스','이','가') → '가'
  function josa(word, withBatchim, withoutBatchim) {
    var s = textOr(word);
    // 끝에 닫는 괄호·따옴표가 붙으면 그 안의 마지막 글자로 받침을 본다: 'LYD(주)' → '주' → 가
    s = s.replace(/[\s)\]}"'”’」』】]+$/, '');
    if (!s) return withoutBatchim;
    var ch = s.charAt(s.length - 1);
    var code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) return ((code - 0xAC00) % 28) ? withBatchim : withoutBatchim;
    if (ch >= '0' && ch <= '9') return ('013678'.indexOf(ch) >= 0) ? withBatchim : withoutBatchim;
    if (/[A-Za-z]/.test(ch)) return ('LMNR'.indexOf(ch.toUpperCase()) >= 0) ? withBatchim : withoutBatchim;
    return withBatchim;
  }

  function fmtDate(value) {
    var m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? (m[1] + '.' + m[2] + '.' + m[3]) : '';
  }

  // ---------------------------------------------------------------- 업종별 4질문(서버 crm_audit.question_set 미러)
  var SINGLE_RULES = [
    [/수학/, '수학학원'], [/영어회화/, '영어회화학원'], [/영어/, '영어학원'], [/국어/, '국어학원'], [/과학/, '과학학원'],
    [/피아노|드럼|기타|바이올린|첼로|보컬|작곡|음악/, '음악학원'], [/미술|드로잉/, '미술학원'],
    [/코딩|프로그래밍|컴퓨터|IT/i, '코딩학원'], [/조리|요리|제과|제빵|바리스타/, '요리학원'], [/디자인/, '디자인학원'], [/전기/, '전기학원'],
    [/태권도|무술|유도|검도/, '태권도'], [/헬스|피트니스/, '헬스장'], [/필라테스/, '필라테스'], [/요가/, '요가원'], [/PT|퍼스널트레이닝/i, 'PT'],
    [/피부과/, '피부과'], [/성형외과/, '성형외과'], [/정형외과/, '정형외과'], [/소아과/, '소아과'], [/안과/, '안과'], [/한의원/, '한의원'], [/치과/, '치과'],
    [/인테리어|리모델링/, '인테리어'], [/미용실|헤어/, '미용실'], [/네일/, '네일'], [/카페/, '카페'], [/베이커리|빵집/, '베이커리'], [/공방/, '공방'], [/키즈카페/, '키즈카페'],
    [/보습/, '보습학원'], [/입시/, '입시학원'], [/직업훈련/, '직업훈련학원'], [/어학/, '어학원'], [/종합/, '종합학원'], [/전문/, '전문학원']
  ];
  var GENERIC_BASE = /(입시|보습|직업훈련|어학원|성인|종합|전문)/;
  function singleKeyword(tokens, suffix) {
    var cands = [];
    (tokens || []).forEach(function (raw) {
      var tok = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!tok) return;
      var core = tok.replace(/\s*(학원|교습소|의원|센터|업체|전문점)$/, '').trim() || tok;
      if (cands.indexOf(core) < 0) cands.push(core);
    });
    if (!cands.length) return '';
    for (var r = 0; r < SINGLE_RULES.length; r++) {
      for (var c = 0; c < cands.length; c++) if (SINGLE_RULES[r][0].test(cands[c])) return SINGLE_RULES[r][1];
    }
    var first = cands[0];
    if (/(학원|교습소|의원|과|원|장|점|실|업체)$/.test(first)) return first;
    return first + (suffix || '학원');
  }
  function naturalCategory(cat) {
    var t = String(cat || '').trim();
    if (!t) return '';
    var m = t.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    if (m) {
      var base = m[1].trim(), inner = m[2].trim();
      var baseTokens = base.split(/[·,\/]/).map(function (s) { return s.trim(); }).filter(Boolean);
      var tokens = inner.split(/[·,\/]/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (tokens.length && (baseTokens.length > 1 || GENERIC_BASE.test(base))) {
        var single = singleKeyword(tokens, '학원');
        if (single) return single;
      }
      return base || t;
    }
    var parts = t.split(/[·,\/]/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (parts.length > 1) {
      var one = singleKeyword(parts, '학원');
      if (one) return one;
    }
    if (/과\s*의원$/.test(t)) return t.replace(/\s*의원$/, '').trim();
    return t;
  }
  var SECTOR_RULES = [
    ['beauty', /미용실|헤어|네일|뷰티|피부관리|에스테틱|왁싱|속눈썹|반영구|메이크업|바버샵|이발/],
    ['fitness', /필라테스|요가|퍼스널트레이닝|(^|[^A-Za-z])PT([^A-Za-z]|$)|헬스|피트니스|크로스핏|복싱|주짓수|수영|클라이밍/i],
    ['stay', /펜션|숙소|풀빌라|호텔|모텔|게스트하우스|리조트|민박|글램핑|캠핑장/],
    ['cafe', /브런치|베이커리|빵집|디저트|(^|[^키즈])카페/],
    ['food', /식당|맛집|음식점|한식|중식|일식|양식|분식|고기|구이|치킨|횟집|초밥|국밥|호프|주점|술집|포차|레스토랑|뷔페|샤브|떡볶이|돈까스|피자|버거/],
    ['academy', /학원|교습소|공부방|과외/]
  ];
  function questionProfile(category) {
    var cat = naturalCategory(category) || textOr(category);
    for (var i = 0; i < SECTOR_RULES.length; i++) {
      var sector = SECTOR_RULES[i][0];
      if (!SECTOR_RULES[i][1].test(cat)) continue;
      if (sector === 'academy') {
        var subject = cat.replace(/(학원|교습소|공부방|과외)$/, '').trim() || '입시';
        return { sector: sector, detail: subject };
      }
      if (sector === 'beauty') {
        var bd = '미용실';
        if (cat.indexOf('네일') >= 0) bd = '네일';
        else if (/헤어|미용|바버|이발/.test(cat)) bd = '미용실';
        else if (/피부|에스테틱/.test(cat)) bd = '피부관리';
        else bd = cat || '미용실';
        return { sector: sector, detail: bd };
      }
      if (sector === 'fitness') {
        var fd = '헬스장';
        if (cat.indexOf('필라테스') >= 0) fd = '필라테스';
        else if (cat.indexOf('요가') >= 0) fd = '요가원';
        else if (/(^|[^A-Za-z])PT([^A-Za-z]|$)|퍼스널트레이닝/i.test(cat)) fd = 'PT';
        else if (/헬스|피트니스/.test(cat)) fd = '헬스장';
        else fd = cat || '헬스장';
        return { sector: sector, detail: fd };
      }
      if (sector === 'stay') {
        var sm = cat.match(/펜션|숙소|풀빌라|호텔|모텔|게스트하우스|리조트|민박|글램핑|캠핑장/);
        return { sector: sector, detail: sm ? sm[0] : (cat || '숙소') };
      }
      return { sector: sector, detail: cat };
    }
    return { sector: 'general', detail: cat || '업체' };
  }
  // 서버 crm_audit.question_set() 과 같은 4질문 — 실제 손님이 AI에 치는 자연스러운 문장.
  function questionSet(name, neighborhood, category) {
    name = textOr(name) || '상호';
    var nb = textOr(neighborhood) || '동네';
    var prof = questionProfile(category);
    var d = prof.detail, s = prof.sector;
    if (s === 'cafe') {
      return [nb + ' 카페 추천해줘', nb + ' 브런치 주차 좋은 카페 추천해줘',
        nb + ' 분위기 좋은 데이트 카페 추천해줘', name + ' 영업시간 주차 어떤 곳이야?'];
    }
    if (s === 'food') {
      return [nb + ' 맛집 추천해줘', nb + ' 가족외식 모임 식당 추천해줘',
        nb + ' 대표메뉴 유명한 곳 추천해줘', name + ' 메뉴 영업시간 어떤 곳이야?'];
    }
    if (s === 'beauty') {
      return [nb + ' ' + d + ' 추천해줘', nb + ' 잘하는 ' + d + ' 예약 쉬운 곳 추천해줘',
        nb + ' 첫방문 가격 후기 좋은 ' + d, name + ' 가격 예약 어떤 곳이야?'];
    }
    if (s === 'fitness') {
      return [nb + ' ' + d + ' 추천해줘', nb + ' 초보 1:1 체형교정 ' + d + ' 추천해줘',
        nb + ' 수강료 주차 편한 ' + d, name + ' 수강료 운영시간 어떤 곳이야?'];
    }
    if (s === 'academy') {
      return [nb + ' ' + d + '학원 추천해줘', nb + ' 초등 중등 ' + d + '학원 추천해줘',
        nb + ' 소수정예 상담 좋은 ' + d + '학원', name + ' 원비 시간 어떤 곳이야?'];
    }
    if (s === 'stay') {
      var first = (d === '숙소' || d === '펜션') ? (nb + ' ' + d + ' 숙소 추천해줘') : (nb + ' ' + d + ' 추천해줘');
      return [first, nb + ' 가족 커플 ' + d + ' 추천해줘', nb + ' 주차 뷰 좋은 ' + d, name + ' 가격 체크인 어떤 곳이야?'];
    }
    return [nb + ' ' + d + ' 추천해줘', nb + ' 잘하는 ' + d + ' 추천해줘',
      nb + ' 후기 좋은 ' + d + ' 어디야?', name + ' 어떤 곳이야?'];
  }

  // ---------------------------------------------------------------- 모델 만들기
  function badgeStyle(status, kind) {
    if (status === 'top') return { bg: COL.brand, fg: '#FFFFFF' };
    if (status === 'mentioned') return { bg: COL.peach, fg: COL.peachInk };
    if (status === 'partial') return { bg: COL.peach, fg: COL.peachInk };
    if (status === 'exact') return { bg: COL.greenBg, fg: COL.green };
    return { bg: COL.stone, fg: COL.stoneInk };  // none: 미노출 / 미인식
  }
  function statusLabel(status, kind) {
    if (kind === 'lookup') return LOOKUP_LABEL[status] || LOOKUP_LABEL.none;
    return STATUS_LABEL[status] || STATUS_LABEL.none;
  }
  function lookupOfEngine(row) {
    if (!row) return {};
    if (Array.isArray(row.questions)) {
      for (var i = 0; i < row.questions.length; i++) if (row.questions[i] && row.questions[i].kind === 'lookup') return row.questions[i];
    }
    if (row.q4 && ('recognized' in row.q4)) return row.q4;
    if (row.q2 && ('recognized' in row.q2)) return row.q2;   // 옛 2질문 레코드: q2 가 상호조회
    return {};
  }
  function legacyMatrix(per, engines, queries) {
    var disc = { key: 'q1', kind: 'discover', question: queries[0] || '', cells: {}, competitors: [] };
    var look = { key: 'q4', kind: 'lookup', question: queries[1] || '', cells: {} };
    engines.forEach(function (k) {
      var row = per[k] || {};
      var q1 = row.q1 || {};
      if ('mentioned' in q1) {
        var rank = Number(q1.rank) || 0;
        var st = !q1.mentioned ? 'none' : ((rank > 0 && rank <= 2) ? 'top' : 'mentioned');
        disc.cells[k] = { status: st, label: STATUS_LABEL[st], rank: rank || null, listed_as: q1.listed_as || '' };
        (q1.competitors || []).forEach(function (c) { if (c && disc.competitors.indexOf(c) < 0) disc.competitors.push(c); });
      }
      var q2 = row.q2 || {};
      if ('recognized' in q2) {
        var st2 = !q2.recognized ? 'none' : (((q2.gaps && q2.gaps.length) || (q2.errors && q2.errors.length)) ? 'partial' : 'exact');
        look.cells[k] = { status: st2, label: LOOKUP_LABEL[st2], info_status: st2, recognized: !!q2.recognized };
      }
    });
    var rows = [];
    if (Object.keys(disc.cells).length) rows.push(disc);
    if (Object.keys(look.cells).length) rows.push(look);
    return rows;
  }

  // a(team_view/public 응답) → 화면·카톡·이미지가 함께 쓰는 깔끔한 모델. 없는 항목은 빈 값으로 두고 지어내지 않는다.
  function buildCardModel(a) {
    a = a || {};
    var sm = a.summary || {};
    var per = sm.per_engine || a.per_engine || {};
    var order = (sm.engines && sm.engines.length) ? sm.engines.slice() : ((a.engines && a.engines.length) ? a.engines.slice() : Object.keys(per));
    var engines = [];
    for (var i = 0; i < order.length; i++) {
      var key = order[i], row = per[key];
      if (!row && !(a.matrix || sm.matrix)) continue;
      engines.push({ key: key, label: textOr((row || {}).label) || ENGINE_DEFAULT[key] || key });
    }
    var name = textOr(a.name);
    var hood = textOr(a.neighborhood);
    var category = textOr(a.category);
    var queries = (a.queries || []).map(textOr).filter(Boolean);
    if (!queries.length) {
      if (hood && category) queries.push(hood + ' ' + category + ' 추천해줘');
      if (name) queries.push(name + ' 어떤 곳이야?');
    }
    var rawMatrix = (a.matrix && a.matrix.length) ? a.matrix : ((sm.matrix && sm.matrix.length) ? sm.matrix : null);
    if (!rawMatrix) rawMatrix = legacyMatrix(per, order, queries);
    var rows = [];
    var perQuestion = [];
    var competitors = [];
    rawMatrix.forEach(function (r) {
      if (!r || !r.cells) return;
      var row = { key: textOr(r.key) || ('q' + (rows.length + 1)), kind: r.kind === 'lookup' ? 'lookup' : 'discover',
        question: textOr(r.question), cells: {}, competitors: [] };
      engines.forEach(function (e) {
        var c = r.cells[e.key];
        if (!c) return;
        var st = textOr(c.status) || (row.kind === 'lookup' ? 'none' : 'none');
        var rank = Number(c.rank) || 0;
        var cell = { status: st, label: textOr(c.label) || statusLabel(st, row.kind) };
        if (row.kind === 'discover') { cell.rank = rank || 0; cell.listedAs = textOr(c.listed_as); }
        else { cell.recognized = ('recognized' in c) ? !!c.recognized : (st !== 'none'); }
        row.cells[e.key] = cell;
      });
      if (row.kind === 'discover') {
        var comps = (r.competitors && r.competitors.length) ? r.competitors.slice() : [];
        if (!comps.length) {
          engines.forEach(function (e) {
            var cellSrc = (per[e.key] || {}).questions;
            var found = null;
            if (Array.isArray(cellSrc)) {
              for (var qi = 0; qi < cellSrc.length; qi++) if (cellSrc[qi] && cellSrc[qi].key === row.key) found = cellSrc[qi];
            } else if (per[e.key] && per[e.key][row.key]) found = per[e.key][row.key];
            if (found) comps = comps.concat(found.competitors || []);
          });
        }
        row.competitors = unique(comps.map(textOr)).slice(0, 4);
        row.competitors.forEach(function (c) { if (competitors.indexOf(c) < 0) competitors.push(c); });
        perQuestion.push({ key: row.key, question: row.question, competitors: row.competitors.slice() });
      }
      rows.push(row);
    });
    competitors = unique(competitors).slice(0, 12);

    var topCount = 0, mentionedCount = 0, noneCount = 0, totalCells = 0;
    rows.forEach(function (r) {
      if (r.kind !== 'discover') return;
      engines.forEach(function (e) {
        var c = r.cells[e.key];
        if (!c) return;
        totalCells += 1;
        if (c.status === 'top') topCount += 1;
        else if (c.status === 'mentioned') mentionedCount += 1;
        else noneCount += 1;
      });
    });
    var ov = sm.overall || a.overall || {};
    if (typeof ov.top_count === 'number' && typeof ov.total_cells === 'number' && typeof ov.none_count === 'number') {
      topCount = ov.top_count; mentionedCount = Number(ov.mentioned_count) || 0; noneCount = ov.none_count; totalCells = ov.total_cells;
    }

    var lookupByEngine = [];
    var gaps = [];
    var lookupSummary = '';
    var recognizedAny = false;
    engines.forEach(function (e) {
      var cell = lookupOfEngine(per[e.key]);
      var row = null;
      for (var ri = 0; ri < rows.length; ri++) if (rows[ri].kind === 'lookup') row = rows[ri];
      var mcell = (row && row.cells[e.key]) || null;
      var st = mcell ? mcell.status : '';
      var rec = mcell ? !!mcell.recognized : !!cell.recognized;
      if (!st) st = !rec ? 'none' : (((cell.gaps && cell.gaps.length) || (cell.errors && cell.errors.length)) ? 'partial' : 'exact');
      if (rec) recognizedAny = true;
      var gs = (cell.gaps || []).map(textOr).filter(Boolean);
      var errs = (cell.errors || []).map(textOr).filter(Boolean);
      // gaps 칩에는 '모르는 정보'(gaps)만 — '영문표기 혼용' 같은 오류 메모(errors)는 섞지 않는다.
      gs.forEach(function (g) { if (gaps.indexOf(g) < 0) gaps.push(g); });
      var sum = rec ? textOr(cell.summary) : '';
      if (sum && !lookupSummary) lookupSummary = sum;
      lookupByEngine.push({ key: e.key, label: e.label, status: st, labelText: statusLabel(st, 'lookup'), recognized: rec,
        summary: sum, gaps: gs, errors: errs });
    });
    if (typeof ov.recognized_any === 'boolean') recognizedAny = ov.recognized_any;
    var lookupExact = 0, lookupPartial = 0, lookupNone = 0;
    lookupByEngine.forEach(function (l) { if (l.status === 'exact') lookupExact++; else if (l.status === 'partial') lookupPartial++; else lookupNone++; });
    if (gaps.length < 0) gaps = [];
    if (!gaps.length && Array.isArray(ov.gaps)) gaps = unique(ov.gaps.map(textOr).filter(Boolean)).slice(0, 5);
    gaps = gaps.slice(0, 6);

    var hit = topCount + mentionedCount;
    var anyMentioned = hit > 0;
    var allHit = totalCells > 0 && hit >= totalCells;
    var officialMissing = (typeof ov.official_missing === 'boolean') ? ov.official_missing : (anyMentioned && !recognizedAny);
    var engineLabels = engines.map(function (e) { return e.label; });
    return {
      name: name, neighborhood: hood, category: category,
      date: fmtDate(a.created_at || sm.measured_at || a.measured_at || a.finished_at || ''),
      queries: queries, engines: engines, engineLabels: engineLabels, engineCount: engines.length,
      rows: rows, perQuestion: perQuestion, competitors: competitors, gaps: gaps,
      lookupByEngine: lookupByEngine, lookupSummary: lookupSummary,
      topCount: topCount, mentionedCount: mentionedCount, noneCount: noneCount, totalCells: totalCells,
      lookupExact: lookupExact, lookupPartial: lookupPartial, lookupNone: lookupNone,
      anyMentioned: anyMentioned, allHit: allHit, hitCount: hit, recognizedAny: recognizedAny, officialMissing: officialMissing,
      // 옛 이름 호환(카드 그리기·테스트)
      allMentioned: allHit,
      shareUrl: textOr(a.share_url || a.shareUrl)
    };
  }

  // 카톡 멘트 — 서버 crm_audit.kakao_copy() 와 같은 문장(3~5줄): 인사 + 3단계 수치(또는 아직 미노출) + 아까운 한 줄 + 링크.
  // 영업/과장 문구·가격·복잡한 설명 금지. 링크(share_url)가 없으면 서버가 만든 기존 kakao_copy 로 폴백한다.
  function buildFriendlyKakaoCopy(a) {
    a = a || {};
    var m = buildCardModel(a);
    if (!m.name) return textOr(a.kakao_copy);
    var link = m.shareUrl;
    if (!link) return textOr(a.kakao_copy);
    var name = m.name;
    var qFirst = m.queries[0] || '';
    var qLookup = m.queries.length > 1 ? m.queries[m.queries.length - 1] : qFirst;
    var comps = m.competitors.slice(0, 2).join('·');
    var subject = name + josa(name, '이', '가');
    var hit = m.topCount + m.mentionedCount, total = m.totalCells;
    var lines = ['안녕하세요, ' + name + ' 사장님!'];
    if (hit <= 0) {
      lines.push('방금 AI(챗GPT 등)에 \'' + qFirst + '\' 물어봤는데 ' + subject + ' 아직 안 잡히고 있더라고요 😅');
    } else {
      lines.push('방금 AI(챗GPT 등)에 \'' + qFirst + '\' 물어봤는데 우선추천 ' + m.topCount + ' · 언급 ' + m.mentionedCount
        + ' · 미노출 ' + m.noneCount + ', 총 ' + total + '칸이더라고요');
    }
    if (comps && hit < total) {
      lines.push('(' + comps + ' 같은 곳만 먼저 뜨길래 아까워서 정리해 봤어요!)');
    } else if (hit > 0 && !m.recognizedAny) {
      lines.push('(그런데 \'' + qLookup + '\'라고 물으면 AI가 아직 정보를 잘 못 찾더라고요)');
    } else if (total > 0 && hit >= total) {
      lines.push('(AI에 더 자주, 먼저 나오게 다듬을 포인트를 정리해 봤어요!)');
    } else if (comps) {
      lines.push('(' + comps + ' 같은 곳이 먼저 뜨길래 아까워서 정리해 봤어요!)');
    }
    lines.push('무료로 보실 수 있게 진단표 링크 남겨 드릴게요 👇');
    lines.push(link);
    return lines.join('\n');
  }

  // ---------------------------------------------------------------- Canvas 그리기
  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth) {
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!s) return [];
    var words = s.split(' ');
    var lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      var cand = cur ? cur + ' ' + w : w;
      if (ctx.measureText(cand).width <= maxWidth) { cur = cand; continue; }
      if (cur) { lines.push(cur); cur = ''; }
      if (ctx.measureText(w).width <= maxWidth) { cur = w; continue; }
      var part = '';
      for (var j = 0; j < w.length; j++) {
        var ch = w.charAt(j);
        if (part && ctx.measureText(part + ch).width > maxWidth) { lines.push(part); part = ch; }
        else part += ch;
      }
      cur = part;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function layout(scratch, a, m) {
    var X = 96, CW = 808, PANEL_X = 40, PANEL_W = 920, TOP = 40;
    var ops = [];
    var y = TOP + 54;

    function push(fn) { ops.push(fn); }
    function rect(x, yy, w, h, r, fill, stroke, lw, dash) {
      push(function (ctx) {
        roundRectPath(ctx, x, yy, w, h, r);
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) {
          ctx.save(); ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2;
          if (dash && ctx.setLineDash) ctx.setLineDash(dash);
          ctx.stroke(); ctx.restore();
        }
      });
    }
    function hline(x1, yy, x2, color, lw) {
      push(function (ctx) {
        ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = lw || 2;
        ctx.beginPath(); ctx.moveTo(x1, yy); ctx.lineTo(x2, yy); ctx.stroke(); ctx.restore();
      });
    }
    function circle(cx, cy, r, fill) {
      push(function (ctx) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); });
    }
    function text(str, x, baseY, size, weight, color, align, maxWidth) {
      push(function (ctx) {
        ctx.font = font(weight, size); ctx.fillStyle = color;
        ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic';
        if (maxWidth) ctx.fillText(str, x, baseY, maxWidth); else ctx.fillText(str, x, baseY);
        ctx.textAlign = 'left';
      });
    }
    // 네모 칸 안에 줄바꿈해서 그린다(밑줄 없음). 반환: {lines, height}
    function block(str, x, yTop, maxWidth, size, weight, color, lh, align) {
      scratch.font = font(weight, size);
      var lines = wrapLines(scratch, str, maxWidth);
      var base = yTop + Math.round(size * 0.86);
      for (var i = 0; i < lines.length; i++) text(lines[i], x, base + i * lh, size, weight, color, align);
      return { lines: lines, height: lines.length ? lines.length * lh : 0 };
    }
    // 둥근 꼬리표를 줄마다 흘려 그린다. 반환: 높이
    function chipsFlow(items, startY, o) {
      scratch.font = font(o.weight, o.size);
      var left = (o.x != null ? o.x : X), width = (o.width != null ? o.width : CW);
      var cx = left, cy = startY, chipH = o.size + o.padY * 2, gap = o.gap || 10;
      for (var i = 0; i < items.length; i++) {
        var tw = scratch.measureText(items[i]).width;
        var w = Math.min(width, tw + o.padX * 2);
        if (cx > left && cx + w > left + width) { cx = left; cy += chipH + gap; }
        rect(cx, cy, w, chipH, chipH / 2, o.bg);
        text(items[i], cx + o.padX, cy + chipH / 2 + o.size * 0.34, o.size, o.weight, o.color, 'left', w - o.padX * 2);
        cx += w + gap;
      }
      return (cy - startY) + chipH;
    }
    // 상태 배지(둥근 채움). cx 가운데, cy 가운데.
    function badge(cx, cy, label, style, opts) {
      var size = opts.size || 23, h = opts.h || 44, padX = opts.padX || 14;
      var maxW = opts.maxW || 130;
      scratch.font = font(800, size);
      var tw = scratch.measureText(label).width;
      var w = Math.min(maxW, Math.max(h, tw + padX * 2));
      var x = cx - w / 2;
      push(function (ctx) {
        roundRectPath(ctx, x, cy - h / 2, w, h, h / 2);
        ctx.fillStyle = style.bg; ctx.fill();
        if (style.stroke) { ctx.save(); ctx.strokeStyle = style.stroke; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore(); }
        ctx.font = font(800, size); ctx.fillStyle = style.fg;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, cx, cy + 1, maxW - 10);
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      });
    }
    function sectionHeader(title, right, titleSize) {
      rect(X, y + 10, 26, 5, 2, COL.brand);
      var size = titleSize || 34;
      scratch.font = font(800, size);
      while (size > 25 && scratch.measureText(title).width > CW - 44) { size -= 2; scratch.font = font(800, size); }
      text(title, X + 40, y + 32, size, 800, COL.navy);
      if (right) text(right, X + CW, y + 30, 22, 600, COL.muted, 'right');
      y += 54;
    }

    // ── 상단: 브랜드 + 측정일
    scratch.font = font(800, 40);
    var amW = scratch.measureText('am').width;
    text('am', X, y + 36, 40, 800, COL.brand);
    text('에오메이트', X + amW + 12, y + 34, 34, 800, COL.navy);
    text('aeomate.kr', X + CW, y + 33, 26, 600, COL.muted, 'right');
    y += 62;
    hline(X, y, X + CW, COL.line, 2);
    y += 38;

    circle(X + 9, y + 17, 8, COL.brand);
    text('무료 AI 진단' + (m.date ? ' · ' + m.date + ' 측정' : ''), X + 28, y + 27, 27, 700, COL.brand);
    y += 46;

    var titleName = m.name || 'AI 검색';
    var fullTitle = titleName + ' AI 검색 진단';
    scratch.font = font(800, 58);
    var titleLines;
    if (scratch.measureText(fullTitle).width <= CW) titleLines = [fullTitle];
    else if (scratch.measureText(titleName).width <= CW) titleLines = [titleName, 'AI 검색 진단'];
    else titleLines = wrapLines(scratch, fullTitle, CW);
    for (var ti = 0; ti < titleLines.length; ti++) text(titleLines[ti], X, y + Math.round(58 * 0.86) + ti * 72, 58, 800, COL.ink);
    y += titleLines.length * 72 + 10;

    var meta = [m.name, m.neighborhood, m.category].filter(Boolean).join(' · ');
    if (meta) { var mb = block(meta, X, y, CW, 29, 600, COL.sub, 40); y += mb.height + 26; }
    else y += 16;

    // ── ① 3단계 요약 히어로(번트 오렌지): 우선추천 · 언급 · 미노출
    var heroH = 182;
    var heroY = y;
    rect(X, heroY, CW, heroH, 28, COL.brand);
    text('발견형 질문 3개 × AI ' + m.engineCount + '곳 = 총 ' + m.totalCells + '칸', X + 36, heroY + 46, 25, 700, 'rgba(255,255,255,0.90)');
    var statCols = [{ n: m.topCount, label: '우선추천' }, { n: m.mentionedCount, label: '언급' }, { n: m.noneCount, label: '미노출' }];
    for (var hi = 0; hi < 3; hi++) {
      var scx = X + CW * ((hi + 0.5) / 3);
      text(String(statCols[hi].n), scx, heroY + 122, 66, 800, '#FFFFFF', 'center');
      text(statCols[hi].label, scx, heroY + 158, 27, 700, 'rgba(255,255,255,0.92)', 'center');
    }
    y = heroY + heroH + 44;

    // ── ② 질문 × AI 매트릭스 표
    sectionHeader('질문 × AI 추천 결과', m.engineLabels.join(' · '), 34);
    var engines = m.engines;
    var n = engines.length;
    var aiColW = n >= 3 ? 150 : (n === 2 ? 200 : 240);
    var qColW = CW - aiColW * n;
    if (m.rows.length && n) {
      var headH = 52;
      rect(X, y, CW, headH, 16, COL.chip, COL.line, 1.5);
      text('질문', X + 20, y + 34, 23, 800, COL.navy);
      for (var he = 0; he < n; he++) {
        text(engines[he].label, X + qColW + aiColW * he + aiColW / 2, y + 34, 22, 700, COL.muted, 'center', aiColW - 10);
      }
      y += headH + 6;
      for (var ri = 0; ri < m.rows.length; ri++) {
        var r = m.rows[ri];
        var isLookup = r.kind === 'lookup';
        var qSize = 24, qLH = 34;
        scratch.font = font(700, qSize);
        var qLines = wrapLines(scratch, r.question || '', qColW - 62);
        var maxQLines = Math.max(qLines.length, 1);
        var cellH = Math.max(78, maxQLines * qLH + 28);
        if (isLookup) rect(X, y, CW, cellH, 0, COL.rowSoft);
        var dotColor = isLookup ? COL.navy : COL.brand;
        circle(X + 24, y + 26, 17, dotColor);
        text(String(ri + 1), X + 24, y + 34, 21, 800, '#FFFFFF', 'center');
        var qBase = y + 26 + Math.round(qSize * 0.36);
        if (qLines.length) {
          for (var ql = 0; ql < qLines.length; ql++) text(qLines[ql], X + 52, qBase + ql * qLH, qSize, 700, COL.ink);
        } else {
          text('—', X + 52, qBase, qSize, 700, COL.light);
        }
        // AI 칸 배지 — 발견형: 우선추천/언급/미노출(+순위), 상호조회: 정확/부분/미인식
        for (var ci = 0; ci < n; ci++) {
          var eng = engines[ci];
          var cell = r.cells[eng.key] || { status: 'none', label: statusLabel('none', r.kind) };
          var style = badgeStyle(cell.status, r.kind);
          var bx = X + qColW + aiColW * ci + aiColW / 2;
          var label = cell.label || statusLabel(cell.status, r.kind);
          var hasRank = !isLookup && cell.rank > 0 && (cell.status === 'top' || cell.status === 'mentioned');
          if (hasRank) {
            badge(bx, y + cellH / 2 - 10, label, style, { size: 22, h: 42, maxW: aiColW - 16 });
            text(cell.rank + '위', bx, y + cellH / 2 + 30, 19, 700, COL.muted, 'center');
          } else {
            badge(bx, y + cellH / 2, label, style, { size: 23, h: 44, maxW: aiColW - 16 });
          }
        }
        hline(X, y + cellH, X + CW, COL.line, 1.5);
        y += cellH;
      }
      y += 14;
      var legend = block('우선추천 = 추천 1~2위(먼저·적극 추천) · 언급 = 3위 이하·보조 언급 · 미노출 = 답변에 없음 · 상호조회: 정확·부분·미인식',
        X, y, CW, 20, 500, COL.muted, 30);
      y += legend.height + 26;
    } else {
      y += 8;
    }

    // ── ③ 질문별 대신 추천된 곳(경쟁처 칩)
    var qWithComps = m.perQuestion.filter(function (q) { return q.competitors && q.competitors.length; });
    if (qWithComps.length) {
      sectionHeader('질문별 대신 추천된 곳', '', 32);
      for (var qi = 0; qi < qWithComps.length; qi++) {
        var item = qWithComps[qi];
        var qIdx = 1;
        for (var k = 0; k < m.rows.length; k++) if (m.rows[k].key === item.key) qIdx = k + 1;
        text('Q' + qIdx, X, y + 24, 24, 800, COL.brandDeep);
        var flowH = chipsFlow(item.competitors, y, { x: X + 50, width: CW - 50, size: 24, weight: 800, color: COL.brandDeep, bg: COL.compBg, padX: 16, padY: 10, gap: 8 });
        y += flowH + 14;
      }
      y += 14;
    }

    // ── ④ 상호조회: AI가 아는 소개 / 아직 모르는 정보(gaps 칩)
    if (m.lookupSummary || m.gaps.length) {
      if (m.lookupSummary) {
        var ib = block('AI 소개  “' + m.lookupSummary + '”', X, y, CW, 25, 600, COL.sub, 35);
        y += ib.height + 12;
      }
      if (m.gaps.length) {
        text('AI가 아직 모르는 정보 (상호 조회)', X, y + 22, 25, 700, COL.red);
        y += 36;
        y += chipsFlow(m.gaps, y, { size: 24, weight: 700, color: COL.red, bg: COL.redBg, padX: 16, padY: 10, gap: 8 });
        y += 14;
      }
      y += 16;
    }

    // ── 한 줄 요약
    y += 4;
    hline(X, y, X + CW, COL.line, 2);
    y += 34;
    var short = ((m.neighborhood ? m.neighborhood + ' ' : '') + (m.category || '')).trim();
    var vline;
    if (!m.anyMentioned) {
      vline = 'AI에 ‘' + (short || '우리 동네') + '’' + josa(short || '우리 동네', '을', '를') + ' 물으면 — 아직 ' + m.name + josa(m.name, '이', '가') + ' 안 나옴';
    } else if (m.officialMissing) {
      vline = 'AI 추천엔 나오지만 — 상호로 물으면 AI가 정보를 못 찾음';
    } else if (m.allHit) {
      vline = 'AI 추천에도 나오고 — AI가 ' + m.name + josa(m.name, '을', '를') + ' 알고 있음';
    } else {
      vline = 'AI에 따라 나오기도, 빠지기도 — 우선추천 ' + m.topCount + ' · 언급 ' + m.mentionedCount + ' · 미노출 ' + m.noneCount;
    }
    var vb = block(vline, X, y, CW, 36, 800, COL.ink, 50);
    y += vb.height + 26;
    hline(X, y, X + CW, COL.line, 2);
    y += 34;

    // ── 하단: 무료 진단 · 에오메이트(aeomate.kr) + 작은 각주
    text('에오메이트 · 무료 진단', X, y + 26, 27, 800, COL.brandDeep);
    text('aeomate.kr', X + CW, y + 25, 25, 600, COL.muted, 'right');
    y += 46;
    var notes = [];
    notes.push('※ ' + (m.date ? m.date + ' 측정 · ' : '') + '같은 질문에도 AI 답은 매번 달라질 수 있으며, 측정 시점 기준 결과입니다');
    if (m.engineLabels.length) notes.push('※ ' + m.engineLabels.join(' · ') + '에 실제로 물어본 결과');
    for (var ni = 0; ni < notes.length; ni++) {
      var nb = block(notes[ni], X, y, CW, 22, 500, COL.muted, 32);
      y += nb.height;
    }
    y += 22;
    var panelBottom = y + 24 + 24;
    ops.unshift(function (ctx) {
      roundRectPath(ctx, PANEL_X, TOP, PANEL_W, panelBottom - TOP, 38);
      ctx.fillStyle = COL.card; ctx.fill();
      ctx.save(); ctx.strokeStyle = COL.line; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
    });
    return { height: panelBottom + 40, ops: ops };
  }

  function renderAuditCard(a) {
    var doc = root.document;
    if (!doc) throw new Error('document 없음');
    var scratch = doc.createElement('canvas').getContext('2d');
    var m = buildCardModel(a);
    var built = layout(scratch, a || {}, m);
    var el = doc.createElement('canvas');
    el.width = W; el.height = built.height;
    var ctx = el.getContext('2d');
    ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, built.height);
    for (var i = 0; i < built.ops.length; i++) built.ops[i](ctx);
    return el;
  }

  // ---------------------------------------------------------------- 저장(공유 시트 → 다운로드 → 미리보기)
  function safeName(s) {
    return String(s || '').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'AI진단표';
  }

  function waitFonts(sample) {
    var doc = root.document;
    if (!doc || !doc.fonts || !doc.fonts.ready) return Promise.resolve();
    var jobs = [doc.fonts.ready && doc.fonts.ready.catch ? doc.fonts.ready.catch(function () {}) : Promise.resolve()];
    if (doc.fonts.load) {
      var specs = ['800 58px "Pretendard Variable"', '800 36px "Pretendard Variable"', '700 32px "Pretendard Variable"', '600 26px "Pretendard Variable"', '500 24px "Pretendard Variable"'];
      for (var i = 0; i < specs.length; i++) {
        try { jobs.push(doc.fonts.load(specs[i], sample).catch(function () {})); } catch (e) {}
      }
    }
    var all = Promise.all(jobs).catch(function () {});
    var timer = new Promise(function (res) { setTimeout(res, 2500); });
    return Promise.race([all, timer]);
  }

  function isIOS(nav) {
    var ua = String(nav.userAgent || '');
    return /iPad|iPhone|iPod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  }

  function showPreview(url, filename, notify) {
    var doc = root.document;
    if (!doc || !doc.body) { if (notify) notify('이미지를 저장하지 못했어요', true); return; }
    var old = doc.getElementById('auImgWrap');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var wrap = doc.createElement('div'); wrap.id = 'auImgWrap'; wrap.className = 'au-imgwrap';
    var box = doc.createElement('div'); box.className = 'au-imgbox';
    var p = doc.createElement('p'); p.textContent = '이미지를 길게 눌러 ‘사진에 저장’을 눌러 주세요';
    var small = doc.createElement('small'); small.textContent = '저장이 안 되면 화면을 캡처해도 좋아요. (' + filename + ')';
    var img = doc.createElement('img'); img.alt = 'AI 검색 무료 진단표'; img.src = url;
    var btn = doc.createElement('button'); btn.type = 'button'; btn.className = 'btn ghost'; btn.textContent = '닫기';
    function close() {
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      if (url && String(url).indexOf('blob:') === 0) {
        try { (root.URL || root.webkitURL).revokeObjectURL(url); } catch (e) {}
      }
    }
    btn.onclick = close;
    wrap.onclick = function (ev) { if (ev.target === wrap) close(); };
    box.appendChild(p); box.appendChild(img); box.appendChild(small); box.appendChild(btn);
    wrap.appendChild(box); doc.body.appendChild(wrap);
    if (notify) notify('이미지를 길게 눌러 저장해 주세요');
  }

  function fallbackDownloadOrPreview(blob, filename, notify) {
    var nav = root.navigator || {};
    var url = null;
    try { url = (root.URL || root.webkitURL).createObjectURL(blob); }
    catch (e) { showPreview('', filename, notify); return; }
    // iOS(특히 카톡·인스타 인앱 브라우저)는 <a download> 가 잘 안 먹는다 → 길게 눌러 저장 미리보기
    if (isIOS(nav)) { showPreview(url, filename, notify); return; }
    var ok = false;
    try {
      var link = root.document.createElement('a');
      if ('download' in link) {
        link.href = url; link.download = filename; link.rel = 'noopener';
        link.style.position = 'fixed'; link.style.left = '-9999px';
        root.document.body.appendChild(link);
        link.click();
        root.document.body.removeChild(link);
        ok = true;
      }
    } catch (e) { ok = false; }
    if (ok) {
      if (notify) notify('이미지를 저장했어요 (다운로드 폴더 확인)');
      setTimeout(function () { try { (root.URL || root.webkitURL).revokeObjectURL(url); } catch (e) {} }, 10000);
    } else {
      showPreview(url, filename, notify);
    }
  }

  function deliverImage(blob, filename, a, notify) {
    var nav = root.navigator || {};
    var file = null;
    try { file = new File([blob], filename, { type: 'image/png' }); } catch (e) {}
    var canShare = false;
    if (file && nav.share && typeof nav.canShare === 'function') {
      try { canShare = !!nav.canShare({ files: [file] }); } catch (e) { canShare = false; }
    }
    if (canShare) {
      return nav.share({ files: [file], title: (a.name || 'AI 진단표') }).then(function () {
        if (notify) notify('공유 창을 열었어요');
      }).catch(function (err) {
        if (err && err.name === 'AbortError') return; // 사용자가 닫은 것 — 조용히
        return fallbackDownloadOrPreview(blob, filename, notify);
      });
    }
    return fallbackDownloadOrPreview(blob, filename, notify);
  }

  // a(진단 데이터) → PNG 파일을 만들어 저장/공유한다. 끝나면 Promise resolve.
  function saveAuditImage(a, toast) {
    var notify = typeof toast === 'function' ? toast : function () {};
    if (!a) return Promise.resolve();
    if (saveAuditImage._busy) return Promise.resolve();
    saveAuditImage._busy = true;
    var sample = [a.name, a.neighborhood, a.category, a.queries && a.queries.join(' '), '우선추천 언급 미노출 정확 부분 미인식 무료 AI 진단 에오메이트 0123456789'].join(' ');
    return waitFonts(sample).then(function () {
      var canvas = renderAuditCard(a);
      return new Promise(function (resolve, reject) {
        if (!canvas.toBlob) { reject(new Error('toBlob 없음')); return; }
        canvas.toBlob(function (blob) { blob ? resolve(blob) : reject(new Error('빈 이미지')); }, 'image/png');
      });
    }).then(function (blob) {
      var filename = safeName(a.name) + '-AI진단표.png';
      return deliverImage(blob, filename, a, notify);
    }).catch(function () {
      notify('이미지를 만들지 못했어요. 다시 시도해 주세요', true);
    }).then(function () { saveAuditImage._busy = false; });
  }

  var api = {
    WIDTH: W,
    questionSet: questionSet,
    questionProfile: questionProfile,
    badgeStyle: badgeStyle,
    buildCardModel: buildCardModel,
    buildFriendlyKakaoCopy: buildFriendlyKakaoCopy,
    renderAuditCard: renderAuditCard,
    saveAuditImage: saveAuditImage,
    _josa: josa,
    _wrap: wrapLines,
    _labels: { top: STATUS_LABEL, lookup: LOOKUP_LABEL }
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TeamAuditImage = api;
})(typeof window !== 'undefined' ? window : this);
