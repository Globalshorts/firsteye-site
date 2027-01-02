// /team 업체 메모 읽기 규칙(team/note.js) — `node --test tests/*.test.js`
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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

// ---------------------------------------------------------------- 동네 자동 추출 (2027-01-02b '물으면' 버그)
test('동네 추출: ~으면·~라면·~다면 어미와 활용형은 행정구역(~면)으로 읽지 않는다', () => {
  const notArea = [
    "AI가 '세종 미용실'을 물으면 다른 곳만 답함",   // 살롱에이 세종점 메모의 실제 문장 → '세종 물으면'이 되던 버그
    '찾으면', '물어보면', '있으면', '아니면', '없으면', '들으면', '거르면', '고르면', '모르면',
    '되면', '가면', '오면', '보면', '하면', '주면', '쓰면', '놓으면', '닫으면', '열면', '먹으면',
    '좋으면', '크면', '작으면', '많으면', '적으면', '그러면', '왜냐면', '만약',
    '있으시면', '올리면', '전화 걸면', '이름도 못 올리면', '가르치면', '도와주면', '해주면',
    '행동', '운동', '활동', '화면', '냉면', '카톡 연동 번호',
  ];
  for (const t of notArea) assert.equal(N.dongFromNote(t), '', t);
  for (const w of ['물으면', '찾으면', '거르면', '있으면', '아니면', '가면', '하면', '화면', '냉면']) assert.equal(N.areaName(w), '', w);
});

test('동네 추출: 진짜 행정구역(동·읍·면)과 괄호·주소 구문은 그대로 읽는다', () => {
  const cases = [
    ['참고: 전의면 상가 2층', '전의면'],
    ['세종 조치원읍 시장 근처', '조치원읍'],
    ['대전 서구 도담동', '도담동'],
    ['(둔산동)', '둔산동'],
    ['참고: 둔산동 상권', '둔산동'],
    ['대전 서구 괴정로11번길 93-12 2층 (갈마동) | 수학학원', '갈마동'],
    ['갈마동 상가 2층', '갈마동'],
    ['탄방동 상가 2층', '탄방동'],
    ['세종 도움동에서 리뷰 86개를 가진 미용실', '도움동'],
    ['둔산동에 있어요', '둔산동'],
    ['청양 대치면 손두부집', '대치면'],       // '치면' 활용형과 겹치지 않는다
    ['계룡 엄사면', '엄사면'],
    ['보령 성주면', '성주면'],
    ['주소: 대전 유성구 봉명동 123', '봉명동'],
  ];
  for (const [text, want] of cases) assert.equal(N.dongFromNote(text), want, text);
  for (const w of ['전의면', '조치원읍', '도담동', '둔산동']) assert.equal(N.areaName(w), w);
  assert.equal(N.areaName('유성구'), '');    // 구(區)·로(路)는 동네 추출 대상(동·읍·면)이 아니다
  // 유성구·가장로는 동·읍·면이 아니다 → 메모에서 동네로 뽑지 않는다
  assert.equal(N.dongFromNote('대전 유성구 가장로 12'), '');
  assert.equal(N.dongFromNote('대전 유성구'), '');
});

test('동네(지역+메모) 합치기: 살롱에이 세종점은 이제 "세종 물으면"이 아니라 "세종 도움동"', () => {
  const note = [
    '뱃지: 홈페이지 없음 · 리뷰 4.4 (86) · 매일 10:00~20:00',
    "아까운 점: 세종 도움동에서 리뷰 86개를 가진 미용실(바버샵)인데 자체 홈페이지가 없어, AI가 '세종 미용실'을 물으면 다른 곳만 답함",
    "찔릴 곳: AI에 '세종 남자 미용실' '세종 바버샵'을 물으면 블로그 후기와 다른 샵만 나오고 이 샵의 시술·가격은 안 나옴",
    '첫 한 마디: "원장님, 세종에서 리뷰 86개나 되시던데 AI에 세종 미용실 물으면 다른 곳만 나오더라고요. 진단표 보내 드릴까요?"',
    '참고: 구글 지도 리뷰 86개(4.4) / 주소 세종특별자치시 도움3로 105-2 302호 / 매일 10:00~20:00(구글 지도 2027-01-02 확인) / 전화 044-867-1566 / 자체 홈페이지 없음',
    '링크: https://maps.google.com/?cid=873042097290375132',
  ].join('\n');
  assert.equal(N.dongFromNote(note), '도움동');
  assert.equal(N.neighborhoodFrom('세종시', note), '세종 도움동');
  assert.ok(!N.neighborhoodFrom('세종시', note).includes('물으면'));
});

test('동네(지역+메모) 합치기: 서버 crm_audit.neighborhood_from() 과 같은 결과', () => {
  const cases = [
    ['대전광역시 동구 천동', '', '대전 천동'],
    ['대전 서구 둔산동', '', '대전 둔산동'],
    ['서울특별시 강남구', '', '서울 강남구'],
    ['대전 서구', '대전 서구 괴정로11번길 93-12 2층 (갈마동) | 수학학원', '대전 서구 갈마동'],
    ['대전 서구', '갈마동 상가 2층', '대전 서구 갈마동'],
    ['대전광역시 서구', '갈마동', '대전 서구 갈마동'],
    ['대전', '갈마동', '대전 갈마동'],
    ['대전 서구', '', '대전 서구'],
    ['', '탄방동 상가 2층', '탄방동'],
    ['', '', ''],
    ['세종시', 'AI가 세종 미용실을 물으면 다른 곳만 답함', '세종'],       // '물으면'은 동네가 아니다
    ['세종특별자치시 전의면', '', '세종 전의면'],
    ['세종특별자치시', '참고: 조치원읍 시장', '세종 조치원읍'],
    ['대전 유성구', '참고: 가장로 12길 3', '대전 유성구'],                 // '가장로'는 동·읍·면이 아니다
    ['대전 유성구 가장로', '', '대전 유성구'],
    ['', "참고: AI가 '세종 미용실'을 물으면 다른 곳만 답함", ''],
    ['', '참고: 전의면 상가', '전의면'],
  ];
  for (const [region, note, want] of cases) assert.equal(N.neighborhoodFrom(region, note), want, JSON.stringify([region, note]));
});

test('동네(지역+메모+주소) 세부 상권: 주소의 동·메모의 랜드마크(대청호) — 서버 crm_audit.neighborhood_from(region, note, address) 과 같은 결과', () => {
  const cases = [
    ['대전 동구', '대청호 뷰 브런치 카페', '', '대전 동구 대청호'],
    ['대전 동구', '', '대청호수로 100', '대전 동구 대청호'],
    ['대전 동구', '리뷰 2,000개 대형 카페', '대전 동구 신촌동 123-4', '대전 동구 신촌동'],
    ['대전 동구', '(신촌동) 대청호 근처', '대전 동구 회남로275번길 227', '대전 동구 신촌동'],
    ['대전 동구', '리뷰 2,099개 대형 카페', '대전 동구 회남로275번길 227', '대전 동구'],   // 동도 랜드마크도 없으면 시·구만
    ['대전광역시 동구 천동', '대청호 뷰', '대전 동구 신촌동 1', '대전 천동'],           // 지역의 동이 가장 구체적
    ['', '', '대전 동구 신촌동 1', '신촌동'],
    ['', '대청호 근처', '', '대청호'],
  ];
  for (const [region, note, address, want] of cases) {
    assert.equal(N.neighborhoodFrom(region, note, address), want, JSON.stringify([region, note, address]));
  }
  assert.equal(N.landmarkFrom('대청호 근처'), '대청호');
});

test('/team 화면은 동네 추출을 team/note.js 에 맡긴다 (인라인 정규식 제거)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'team/index.html'), 'utf8');
  assert.ok(html.includes('return TN.dongFromNote(note);'));
  assert.ok(html.includes('return TN.neighborhoodFrom(region,note,address);'));
  assert.ok(!html.includes('(?:^|[^가-힣])([가-힣]{1,6}(?:동|읍|면))'), '옛 인라인 정규식이 남아 있으면 안 된다');
});
