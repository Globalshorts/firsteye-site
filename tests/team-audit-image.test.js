// /team AI 무료 진단표 v2(2027-01-03) — 업종별 4질문·우선추천/언급/미노출 매트릭스 · 친근한 카톡 멘트 · Canvas PNG 정적 검사
// `node --test tests/*.test.js`
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const AI = require('../team/audit-image.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const teamHtml = read('team/index.html');
const imageJs = read('team/audit-image.js');
const publicHtml = read('r/index.html');

const NAMES = { chatgpt: 'ChatGPT', gemini: 'Gemini', perplexity: 'Perplexity' };
const LAB = { top: '우선추천', mentioned: '언급', none: '미노출' };
const LLAB = { exact: '정확', partial: '부분', none: '미인식' };
const QS = ['대전 중구 대흥동 카페 추천해줘', '대전 중구 대흥동 브런치 주차 좋은 카페 추천해줘',
  '대전 중구 대흥동 분위기 좋은 데이트 카페 추천해줘', '알텍당 영업시간 주차 어떤 곳이야?'];

// 서버 crm_audit.CrmAuditService.team_view() 응답 v2(질문 4개 × 3단계)를 흉내 낸다.
function makeAuditV2(spec) {
  spec = spec || {};
  const engines = spec.engines || ['chatgpt', 'gemini', 'perplexity'];
  const queries = spec.queries || QS;
  const baseCells = {
    chatgpt: [{ status: 'top', rank: 2, comps: ['아도니스', '덩치레코드 LP바'] },
      { status: 'mentioned', rank: 3, comps: ['아도니스'] }, { status: 'none', comps: [] }],
    gemini: [{ status: 'none', comps: ['아도니스'] }, { status: 'top', rank: 1, comps: ['아도니스'] }, { status: 'none', comps: [] }],
    perplexity: [{ status: 'none', comps: [] }, { status: 'none', comps: [] }, { status: 'none', comps: [] }],
  };
  const baseLooks = {
    chatgpt: { status: 'partial', recognized: true, gaps: ['영업시간', '주차'], errors: [], summary: '대전 대흥동의 음악카페' },
    gemini: { status: 'exact', recognized: true, gaps: [], errors: [], summary: '음악이 나오는 카페' },
    perplexity: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' },
  };
  const cells = Object.assign({}, baseCells, spec.cells || {});
  const looks = Object.assign({}, baseLooks, spec.looks || {});
  const rows = [];
  for (let i = 0; i < 3; i++) {
    const row = { key: 'q' + (i + 1), kind: 'discover', question: queries[i], cells: {}, competitors: [] };
    engines.forEach((k) => {
      const c = cells[k][i];
      row.cells[k] = { status: c.status, label: LAB[c.status], rank: c.rank || null, listed_as: '' };
      (c.comps || []).forEach((x) => { if (!row.competitors.includes(x)) row.competitors.push(x); });
    });
    row.competitors = row.competitors.slice(0, 4);
    rows.push(row);
  }
  const lrow = { key: 'q4', kind: 'lookup', question: queries[3], cells: {} };
  engines.forEach((k) => {
    const l = looks[k];
    lrow.cells[k] = { status: l.status, label: LLAB[l.status], info_status: l.status, recognized: l.recognized };
  });
  rows.push(lrow);
  const per = {};
  let top = 0, men = 0, none = 0, total = 0;
  engines.forEach((k) => {
    const qcells = [];
    for (let i = 0; i < 3; i++) {
      const c = cells[k][i];
      total++; if (c.status === 'top') top++; else if (c.status === 'mentioned') men++; else none++;
      qcells.push({ key: 'q' + (i + 1), kind: 'discover', question: queries[i], status: c.status, label: LAB[c.status],
        rank: c.rank || null, competitors: c.comps || [], sources: [], answer: '답변' });
    }
    const l = looks[k];
    qcells.push({ key: 'q4', kind: 'lookup', question: queries[3], status: l.status, label: LLAB[l.status], info_status: l.status,
      recognized: l.recognized, summary: l.summary, gaps: l.gaps, errors: l.errors, sources: [], answer: '답변' });
    per[k] = { label: NAMES[k], questions: qcells, q1: qcells[0], q2: qcells[1], q3: qcells[2], q4: qcells[3] };
  });
  const recognizedAny = engines.some((k) => looks[k].recognized);
  const competitors = [];
  rows.forEach((r) => { if (r.kind === 'discover') r.competitors.forEach((c) => { if (!competitors.includes(c)) competitors.push(c); }); });
  const gaps = [];
  engines.forEach((k) => (looks[k].gaps || []).forEach((g) => { if (!gaps.includes(g)) gaps.push(g); }));
  const lookupExact = engines.filter((k) => looks[k].status === 'exact').length;
  const lookupPartial = engines.filter((k) => looks[k].status === 'partial').length;
  const lookupNone = engines.filter((k) => looks[k].status === 'none').length;
  const overall = {
    schema_version: 2, top_count: top, mentioned_count: men, none_count: none, total_cells: total, engine_count: engines.length,
    lookup_exact: lookupExact, lookup_partial: lookupPartial, lookup_none: lookupNone,
    mentioned_any: top + men > 0, recognized_any: recognizedAny, official_missing: (top + men > 0) && !recognizedAny,
    competitors: competitors.slice(0, 8), gaps: gaps.slice(0, 6),
  };
  const summary = {
    schema_version: 2, measured_at: '2027-01-03T01:00:00', engines, per_engine: per, matrix: rows, overall,
    verdict: '우선추천 ' + top + ' · 언급 ' + men + ' · 미노출 ' + none,
  };
  return {
    ok: true, id: 9, lead_id: 248, status: 'done', error: '', name: spec.name || '알텍당',
    neighborhood: spec.neighborhood || '대전 중구 대흥동', category: spec.category || '음악카페',
    queries, schema_version: 2, matrix: rows, summary, overall, per_engine: per,
    results: {}, kakao_copy: spec.kakao_copy || '서버 카톡 폴백',
    share_url: 'share_url' in spec ? spec.share_url : 'https://aeomate.kr/r/?id=AbCdEf123456',
    created_at: spec.created_at || '2027-01-03T01:00:00', refresh_available_at: '2027-01-04T01:00',
    // 개인 정보가 섞여 들어와도 카드·멘트에는 절대 나가면 안 된다
    phone: '010-0000-0000', note: '자택 주소 대전 서구 가장로 107', address: '대전 서구 가장로 107', owner: '최승호',
  };
}

// 옛 질문 2개 레코드(방어 확인)
function makeLegacyAudit() {
  const per = {
    chatgpt: { label: 'ChatGPT', q1: { mentioned: true, rank: 3, competitors: ['한빛인테리어'], listed_as: '', sources: [], answer: '' },
      q2: { recognized: false, summary: '', gaps: ['가격', '영업시간'], errors: [], sources: [], answer: '' } },
    gemini: { label: 'Gemini', q1: { mentioned: false, rank: null, competitors: ['한빛인테리어'], listed_as: '', sources: [], answer: '' },
      q2: { recognized: false, summary: '', gaps: ['가격'], errors: [], sources: [], answer: '' } },
  };
  return {
    ok: true, id: 3, status: 'done', name: 'LYD(주)', neighborhood: '대전 둔산동', category: '인테리어',
    queries: ['대전 둔산동 인테리어 추천해줘', 'LYD(주) 어떤 곳이야?'], schema_version: 1,
    summary: { engines: ['chatgpt', 'gemini'], per_engine: per, overall: { mentioned_any: true, recognized_any: false,
      competitors: ['한빛인테리어'], gaps: ['가격', '영업시간'], official_missing: true } },
    kakao_copy: '원장님, 에오메이트입니다. 옛 멘트 그대로', share_url: 'https://aeomate.kr/r/?id=Legacy1234567',
    created_at: '2026-12-21T14:00:00',
  };
}

const linesOf = (s) => s.split('\n');
const STIFF = ['상담', '보장', '계약', '구조화', 'JSON-LD', '요금', '할인', '프리미엄', '최적화', '가격'];

// --------------------------------------------------------------------------- 업종별 4질문(서버 crm_audit.question_set 미러)
test('questionSet — 업종별 4질문(발견형 3 + 상호조회 1)이 서버 crm_audit.question_set 과 같다', () => {
  const q = (cat) => AI.questionSet('테스트샵', '대전 둔산동', cat);
  assert.deepEqual(q('카페'), ['대전 둔산동 카페 추천해줘', '대전 둔산동 브런치 주차 좋은 카페 추천해줘',
    '대전 둔산동 분위기 좋은 데이트 카페 추천해줘', '테스트샵 영업시간 주차 어떤 곳이야?']);
  assert.deepEqual(q('음악카페'), q('카페'));
  assert.deepEqual(q('식당'), ['대전 둔산동 맛집 추천해줘', '대전 둔산동 가족외식 모임 식당 추천해줘',
    '대전 둔산동 대표메뉴 유명한 곳 추천해줘', '테스트샵 메뉴 영업시간 어떤 곳이야?']);
  assert.deepEqual(q('미용실'), ['대전 둔산동 미용실 추천해줘', '대전 둔산동 잘하는 미용실 예약 쉬운 곳 추천해줘',
    '대전 둔산동 첫방문 가격 후기 좋은 미용실', '테스트샵 가격 예약 어떤 곳이야?']);
  assert.deepEqual(q('바버샵'), q('미용실'));
  assert.deepEqual(q('네일'), ['대전 둔산동 네일 추천해줘', '대전 둔산동 잘하는 네일 예약 쉬운 곳 추천해줘',
    '대전 둔산동 첫방문 가격 후기 좋은 네일', '테스트샵 가격 예약 어떤 곳이야?']);
  assert.deepEqual(q('필라테스'), ['대전 둔산동 필라테스 추천해줘', '대전 둔산동 초보 1:1 체형교정 필라테스 추천해줘',
    '대전 둔산동 수강료 주차 편한 필라테스', '테스트샵 수강료 운영시간 어떤 곳이야?']);
  assert.deepEqual(q('헬스장'), ['대전 둔산동 헬스장 추천해줘', '대전 둔산동 초보 1:1 체형교정 헬스장 추천해줘',
    '대전 둔산동 수강료 주차 편한 헬스장', '테스트샵 수강료 운영시간 어떤 곳이야?']);
  assert.deepEqual(q('요가원'), ['대전 둔산동 요가원 추천해줘', '대전 둔산동 초보 1:1 체형교정 요가원 추천해줘',
    '대전 둔산동 수강료 주차 편한 요가원', '테스트샵 수강료 운영시간 어떤 곳이야?']);
  assert.deepEqual(q('PT'), ['대전 둔산동 PT 추천해줘', '대전 둔산동 초보 1:1 체형교정 PT 추천해줘',
    '대전 둔산동 수강료 주차 편한 PT', '테스트샵 수강료 운영시간 어떤 곳이야?']);
  assert.deepEqual(q('수학학원'), ['대전 둔산동 수학학원 추천해줘', '대전 둔산동 초등 중등 수학학원 추천해줘',
    '대전 둔산동 소수정예 상담 좋은 수학학원', '테스트샵 원비 시간 어떤 곳이야?']);
  assert.deepEqual(q('음악학원'), ['대전 둔산동 음악학원 추천해줘', '대전 둔산동 초등 중등 음악학원 추천해줘',
    '대전 둔산동 소수정예 상담 좋은 음악학원', '테스트샵 원비 시간 어떤 곳이야?']);
  assert.deepEqual(q('입시·보습학원(수학)'), q('수학학원'));   // 자연어 업종 정리 후 같은 세트
  assert.deepEqual(q('펜션'), ['대전 둔산동 펜션 숙소 추천해줘', '대전 둔산동 가족 커플 펜션 추천해줘',
    '대전 둔산동 주차 뷰 좋은 펜션', '테스트샵 가격 체크인 어떤 곳이야?']);
  assert.deepEqual(q('호텔'), ['대전 둔산동 호텔 추천해줘', '대전 둔산동 가족 커플 호텔 추천해줘',
    '대전 둔산동 주차 뷰 좋은 호텔', '테스트샵 가격 체크인 어떤 곳이야?']);
  // 병원·노무·세무는 전용 템플릿 없이 일반 폴백
  assert.deepEqual(q('피부과'), ['대전 둔산동 피부과 추천해줘', '대전 둔산동 잘하는 피부과 추천해줘',
    '대전 둔산동 후기 좋은 피부과 어디야?', '테스트샵 어떤 곳이야?']);
  assert.deepEqual(q('세무사'), ['대전 둔산동 세무사 추천해줘', '대전 둔산동 잘하는 세무사 추천해줘',
    '대전 둔산동 후기 좋은 세무사 어디야?', '테스트샵 어떤 곳이야?']);
  assert.deepEqual(q('키즈카페'), ['대전 둔산동 키즈카페 추천해줘', '대전 둔산동 잘하는 키즈카페 추천해줘',
    '대전 둔산동 후기 좋은 키즈카페 어디야?', '테스트샵 어떤 곳이야?']);
  assert.deepEqual(AI.questionSet('팡시온', '대전 동구 대청호', '카페'),
    ['대전 동구 대청호 카페 추천해줘', '대전 동구 대청호 브런치 주차 좋은 카페 추천해줘',
      '대전 동구 대청호 분위기 좋은 데이트 카페 추천해줘', '팡시온 영업시간 주차 어떤 곳이야?']);
});

// --------------------------------------------------------------------------- 카톡 멘트(3~5줄, 친근한 톤)
test('카톡 멘트 ① 일부 노출 — 3단계 수치 + 아까운 한 줄 + 링크, 5줄 이하', () => {
  const a = makeAuditV2();
  const copy = AI.buildFriendlyKakaoCopy(a);
  const lines = linesOf(copy);
  assert.equal(lines.length, 5);
  assert.equal(lines[0], '안녕하세요, 알텍당 사장님!');
  assert.equal(lines[1], "방금 AI(챗GPT 등)에 '대전 중구 대흥동 카페 추천해줘' 물어봤는데 우선추천 2 · 언급 1 · 미노출 6, 총 9칸이더라고요");
  assert.equal(lines[2], '(아도니스·덩치레코드 LP바 같은 곳만 먼저 뜨길래 아까워서 정리해 봤어요!)');
  assert.equal(lines[3], '무료로 보실 수 있게 진단표 링크 남겨 드릴게요 👇');
  assert.equal(lines[4], 'https://aeomate.kr/r/?id=AbCdEf123456');
  for (const bad of STIFF) assert.ok(!copy.includes(bad), `딱딱한 영업 표현 없음: ${bad}`);
  assert.equal(copy.split('https://').length - 1, 1, '링크 1개');
});

test('카톡 멘트 ② 전부 미노출(0칸) — "아직 안 잡히고 있더라고요" + 경쟁처 한 줄', () => {
  const noneCells = { status: 'none', comps: [] };
  const a = makeAuditV2({
    cells: { chatgpt: [noneCells, noneCells, noneCells], gemini: [noneCells, noneCells, noneCells], perplexity: [noneCells, noneCells, noneCells] },
    looks: { chatgpt: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' },
      gemini: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' },
      perplexity: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' } },
  });
  const copy = AI.buildFriendlyKakaoCopy(a);
  assert.ok(copy.includes("방금 AI(챗GPT 등)에 '대전 중구 대흥동 카페 추천해줘' 물어봤는데 알텍당이 아직 안 잡히고 있더라고요"));
  assert.ok(!copy.includes('우선추천 0 · 언급 0 · 미노출 9'));
  const m = AI.buildCardModel(a);
  assert.equal(m.topCount, 0); assert.equal(m.mentionedCount, 0); assert.equal(m.noneCount, 9); assert.equal(m.totalCells, 9);
  assert.equal(m.anyMentioned, false);
});

test('카톡 멘트 ③ 전부 노출 + 상호 조회는 아직 못 찾음 — 빠진 질문을 짚어 준다', () => {
  const top = { status: 'top', rank: 1, comps: [] };
  const a = makeAuditV2({
    cells: { chatgpt: [top, top, top], gemini: [top, top, top], perplexity: [top, top, top] },
    looks: { chatgpt: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' },
      gemini: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' },
      perplexity: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' } },
  });
  const copy = AI.buildFriendlyKakaoCopy(a);
  assert.ok(copy.includes('우선추천 9 · 언급 0 · 미노출 0, 총 9칸이더라고요'));
  assert.ok(copy.includes("(그런데 '알텍당 영업시간 주차 어떤 곳이야?'라고 물으면 AI가 아직 정보를 잘 못 찾더라고요)"));
  assert.ok(!copy.includes('아직 안 잡히고'));
  assert.ok(linesOf(copy).length <= 5);
  const m = AI.buildCardModel(a);
  assert.equal(m.allHit, true);
  assert.equal(m.recognizedAny, false);
  assert.equal(m.officialMissing, true);
});

test('카톡 멘트 ④ 전부 노출 + AI가 알고 있음 — 담백하게 다듬을 포인트로 연결', () => {
  const top = { status: 'top', rank: 1, comps: [] };
  const ex = { status: 'exact', recognized: true, gaps: [], errors: [], summary: '대전 중구의 음악이 나오는 카페' };
  const a = makeAuditV2({
    cells: { chatgpt: [top, top, top], gemini: [top, top, top], perplexity: [top, top, top] },
    looks: { chatgpt: ex, gemini: ex, perplexity: ex },
  });
  const copy = AI.buildFriendlyKakaoCopy(a);
  assert.ok(copy.includes('우선추천 9 · 언급 0 · 미노출 0, 총 9칸이더라고요'));
  assert.ok(copy.includes('(AI에 더 자주, 먼저 나오게 다듬을 포인트를 정리해 봤어요!)'));
  assert.ok(linesOf(copy).length <= 5);
  const m = AI.buildCardModel(a);
  assert.equal(m.lookupExact, 3); assert.equal(m.recognizedAny, true); assert.equal(m.officialMissing, false);
});

test('카톡 멘트 ⑤ 경쟁처가 없으면 괄호 줄을 생략한다(4줄)', () => {
  const none = { status: 'none', comps: [] };
  const a = makeAuditV2({
    cells: { chatgpt: [none, none, none], gemini: [none, none, none], perplexity: [none, none, none] },
    looks: { chatgpt: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' },
      gemini: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' },
      perplexity: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' } },
  });
  const copy = AI.buildFriendlyKakaoCopy(a);
  const lines = linesOf(copy);
  assert.equal(lines.length, 4, copy);
  assert.ok(!copy.includes('같은 곳만 먼저'));
  assert.equal(lines[lines.length - 1], a.share_url);
});

test('카톡 멘트 ⑥ 링크가 없으면 서버 kakao_copy로 폴백, 이름도 없으면 빈 값', () => {
  const a = makeAuditV2({ share_url: '' });
  assert.equal(AI.buildFriendlyKakaoCopy(a), '서버 카톡 폴백');
  assert.equal(AI.buildFriendlyKakaoCopy({}), '');
  assert.equal(AI.buildFriendlyKakaoCopy(null), '');
});

test('조사(이/가)는 받침에 맞춰 고른다', () => {
  assert.equal(AI._josa('아도니스', '이', '가'), '가');
  assert.equal(AI._josa('알텍당', '이', '가'), '이');
  assert.equal(AI._josa('세상을 바꾸는 음악학원', '이', '가'), '이');
  assert.equal(AI._josa('피부과', '이', '가'), '가');
  assert.equal(AI._josa('LYD(주)', '이', '가'), '가');
  assert.equal(AI._josa('(주)한빛', '이', '가'), '이');
  const none = { status: 'none', comps: [] };
  const a = makeAuditV2({ name: '아도니스',
    cells: { chatgpt: [none, none, none], gemini: [none, none, none], perplexity: [none, none, none] },
    looks: { chatgpt: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' },
      gemini: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' },
      perplexity: { status: 'none', recognized: false, gaps: [], errors: [], summary: '' } } });
  assert.ok(AI.buildFriendlyKakaoCopy(a).includes('아도니스가 아직 안 잡히고 있더라고요'));
});

// --------------------------------------------------------------------------- 모델
test('buildCardModel — 4질문 × 3 AI 매트릭스·3단계 숫자·질문별 경쟁처·빈 정보, 개인 정보는 버린다', () => {
  const m = AI.buildCardModel(makeAuditV2());
  assert.equal(m.date, '2027.01.03');
  assert.equal(m.engineCount, 3);
  assert.equal(m.rows.length, 4);
  assert.deepEqual(m.rows.map((r) => r.kind), ['discover', 'discover', 'discover', 'lookup']);
  assert.deepEqual(m.rows.map((r) => r.question), QS);
  assert.equal((m.topCount + m.mentionedCount + m.noneCount), m.totalCells);
  assert.deepEqual([m.topCount, m.mentionedCount, m.noneCount, m.totalCells], [2, 1, 6, 9]);
  assert.deepEqual(m.rows[0].cells.chatgpt, { status: 'top', label: '우선추천', rank: 2, listedAs: '' });
  assert.deepEqual(m.rows[0].cells.gemini, { status: 'none', label: '미노출', rank: 0, listedAs: '' });
  assert.equal(m.rows[1].cells.chatgpt.label, '언급');
  assert.equal(m.rows[1].cells.chatgpt.rank, 3);
  assert.equal(m.rows[3].cells.chatgpt.label, '부분');
  assert.equal(m.rows[3].cells.gemini.label, '정확');
  assert.equal(m.rows[3].cells.perplexity.label, '미인식');
  assert.deepEqual(m.perQuestion.map((q) => q.competitors), [['아도니스', '덩치레코드 LP바'], ['아도니스'], []]);
  assert.deepEqual(m.competitors, ['아도니스', '덩치레코드 LP바']);
  assert.deepEqual(m.gaps, ['영업시간', '주차']);
  assert.equal(m.lookupSummary, '대전 대흥동의 음악카페');
  assert.equal(m.anyMentioned, true); assert.equal(m.allHit, false);
  assert.equal(m.recognizedAny, true); assert.equal(m.officialMissing, false);
  assert.equal(m.shareUrl, 'https://aeomate.kr/r/?id=AbCdEf123456');
  const blob = JSON.stringify(m);
  for (const privateBit of ['010-0000-0000', '가장로', '최승호', 'lead_id']) assert.ok(!blob.includes(privateBit), privateBit);
});

test('buildCardModel — 옛 질문 2개 레코드도 깨지지 않는다(2행 표·3단계 라벨로 방어)', () => {
  const m = AI.buildCardModel(makeLegacyAudit());
  assert.equal(m.rows.length, 2);
  assert.deepEqual(m.rows.map((r) => r.kind), ['discover', 'lookup']);
  assert.equal(m.rows[0].cells.chatgpt.label, '언급');        // rank 3 → 언급
  assert.equal(m.rows[0].cells.gemini.label, '미노출');
  assert.equal(m.rows[1].cells.chatgpt.label, '미인식');
  assert.deepEqual([m.topCount, m.mentionedCount, m.noneCount, m.totalCells], [0, 1, 1, 2]);   // q1 1행 × AI 2곳 중 1곳 언급·1곳 미노출
  assert.equal(m.recognizedAny, false); assert.equal(m.anyMentioned, true); assert.equal(m.recognizedAny === false, true);
  assert.deepEqual(m.gaps, ['가격', '영업시간']);
  const copy = AI.buildFriendlyKakaoCopy(makeLegacyAudit());
  assert.ok(copy.startsWith('안녕하세요, LYD(주) 사장님!'));
  assert.ok(copy.includes('우선추천 0 · 언급 1 · 미노출 1, 총 2칸이더라고요'));
  assert.ok(copy.includes('(한빛인테리어 같은 곳만 먼저 뜨길래 아까워서 정리해 봤어요!)'));
});

test('badgeStyle — 우선추천=번트 오렌지 채움, 언급=연한 피치, 미노출=연한 스톤, 상호조회 정확/부분/미인식', () => {
  assert.deepEqual(AI.badgeStyle('top', 'discover'), { bg: '#C84323', fg: '#FFFFFF' });
  assert.deepEqual(AI.badgeStyle('mentioned', 'discover'), { bg: '#FBE9E3', fg: '#9A3412' });
  assert.deepEqual(AI.badgeStyle('none', 'discover'), { bg: '#F1EFEA', fg: '#78716C' });
  assert.deepEqual(AI.badgeStyle('exact', 'lookup'), { bg: '#E7F4ED', fg: '#2B6A4C' });
  assert.deepEqual(AI.badgeStyle('partial', 'lookup'), { bg: '#FBE9E3', fg: '#9A3412' });
  assert.deepEqual(AI.badgeStyle('none', 'lookup'), { bg: '#F1EFEA', fg: '#78716C' });
  assert.deepEqual(AI._labels.top, { top: '우선추천', mentioned: '언급', none: '미노출' });
  assert.deepEqual(AI._labels.lookup, { exact: '정확', partial: '부분', none: '미인식' });
});

// --------------------------------------------------------------------------- 화면 정적 검사
test('team/index.html — v2 4질문 요약·질문×AI 표 + 옛 전화 대본 카드 없음 + 이미지로 저장·새 카톡 멘트 유지', () => {
  for (const gone of ['전화할 때 그대로 읽는 카드', 'callBox', 'auCopyScript', 'au-call', 'objection_tips', 'call_script', 'sales_card']) {
    assert.ok(!teamHtml.includes(gone), `제거 확인: ${gone}`);
  }
  assert.ok(!teamHtml.includes('질문 2개씩'), '옛 질문 2개 안내 문구 제거');
  assert.ok(teamHtml.includes('<script src="/team/audit-image.js"></script>'));
  assert.ok(teamHtml.includes('id="auSaveImage"') && teamHtml.includes('🖼️ 이미지로 저장'));
  assert.match(teamHtml, /<textarea class="input au-copy" id="auCopy" readonly>'\+esc\(kakaoText\)\+'<\/textarea>'/);
  assert.ok(teamHtml.includes("copyText(kakaoText,'카톡 멘트를 복사했어요')"));
  assert.ok(teamHtml.includes('TeamAuditImage.buildFriendlyKakaoCopy(a)') && teamHtml.includes("||a.kakao_copy||''"));
  assert.ok(teamHtml.includes('TeamAuditImage.saveAuditImage(a, toast)'));
  assert.ok(teamHtml.includes('.au-imgwrap{') && teamHtml.includes('.au-imgbox '));
  assert.ok(!teamHtml.includes("esc(a.kakao_copy||'')"), '옛 서버 카톡 멘트를 그대로 그리지 않는다');
  // v2: 요약(우선추천·언급·미노출) + 질문×AI 표 + 업종별 4질문 미리보기
  assert.ok(teamHtml.includes('auMatrixHtml') && teamHtml.includes('class="au-mat"'));
  assert.ok(teamHtml.includes('au-sum') && teamHtml.includes('au-sum-stats'));
  for (const word of ['우선추천', '언급', '미노출', '정확', '부분', '미인식', '대신 뜬 곳', '아직 모르는 정보', 'AI 소개']) assert.ok(teamHtml.includes(word), word);
  assert.ok(teamHtml.includes('TeamAuditImage.questionSet'), '미리보기 4질문은 audit-image.js questionSet 사용');
  assert.ok(teamHtml.includes("neighborhoodFrom(lead.region,lead.note,lead.address||'')"), '주소까지 넘겨 세부 동네 추출');
});


test('team/audit-image.js — 외부 CDN 없이 Canvas 2D·공유 시트·다운로드·길게 눌러 저장 순서 + v2 색·문구', () => {
  assert.ok(imageJs.includes('Canvas') || imageJs.includes('getContext'));
  assert.ok(imageJs.includes('canvas.toBlob'));
  assert.ok(imageJs.includes('canShare') && imageJs.includes('nav.share') && imageJs.includes('AbortError'));
  assert.ok(imageJs.includes('createObjectURL') && imageJs.includes('link.download = filename'));
  assert.ok(imageJs.includes('길게 눌러') && imageJs.includes('showPreview'));
  assert.ok(imageJs.includes('fonts.ready') && imageJs.includes('Pretendard Variable'));
  assert.ok(imageJs.includes('window.TeamAuditImage') || imageJs.includes('root.TeamAuditImage'));
  for (const color of ['#C84323', '#F7F3EA', '#1C1917', '#FBE9E3', '#9A3412', '#F1EFEA', '#78716C']) assert.ok(imageJs.includes(color), color);
  assert.ok(!/html2canvas|cdn\.|https?:\/\//.test(imageJs), '외부 CDN·URL 없음');
  assert.ok(!/a\.phone|a\.note|a\.address|lead_id/.test(imageJs), '개인 정보 필드는 쓰지 않는다');
  // v2 카드: 3단계 요약 히어로 + 질문×AI 표 + 질문별 경쟁처 + 모르는 정보 칩 + 정직한 각주
  for (const word of ['우선추천', '언급', '미노출', '질문 × AI 추천 결과', '질문별 대신 추천된 곳', '아직 모르는 정보',
    '같은 질문에도 AI 답은 매번 달라질 수 있으며', '측정 시점 기준 결과']) assert.ok(imageJs.includes(word), word);
  assert.equal(AI.WIDTH, 1000);
  assert.ok(!imageJs.includes('devicePixelRatio'));
});

test('r/index.html — 공개 진단표 v2: 히어로 요약 + 질문×AI 매트릭스 표 + 경쟁처·gaps 칩 + 정직한 각주', () => {
  for (const word of ['우선추천', '언급', '미노출', '정확', '부분', '미인식', 'class="mat"', 'sumcard', 'sumstats',
    '질문 × AI 결과', '질문별로 대신 추천된 곳', '아직 모르는 정보', '같은 질문에도 AI 답은 매번 달라질 수 있으며, 측정 시점 기준 결과입니다',
    '/api/crm?p=public-audit/', 'consult', 'cfPhone', 'cfAgree', 'OX로 알아보는 AI 준비도']) {
    assert.ok(publicHtml.includes(word), word);
  }
  for (const hex of ['#C84323', '#FBE9E3', '#9A3412', '#F1EFEA', '#78716C', '#E7F4ED', '#2B6A4C']) assert.ok(publicHtml.includes(hex), hex);
  // 옛 챗GPT 대화 카드·AI 전환 칩 UI 는 걷어 냈다(4질문 매트릭스로 대체)
  assert.ok(!publicHtml.includes('class="chatcard"') && !publicHtml.includes('class="tabs"') && !publicHtml.includes('class="echips"'));
  assert.ok(!publicHtml.includes('공개 진단표에는 미노출'), '내부 문구 없음');
  // 옛 2질문 레코드 방어 코드가 남아 있다
  assert.ok(publicHtml.includes('옛 질문 2개 레코드'));
});
