// /team 지역·업종 필터 규칙(team/filters.js) — `node --test tests/`
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../team/filters.js');

test('전국 17개 시/도와 시/군/구 목록', () => {
  assert.equal(F.SIDO_ORDER.length, 17);
  assert.equal(F.SIGUNGU['서울'].length, 25);
  assert.equal(F.SIGUNGU['경기'].length, 31);
  assert.deepEqual(F.SIGUNGU['대전'], ['대덕구', '동구', '서구', '유성구', '중구']);
  for (const s of F.SIDO_ORDER) assert.ok(Array.isArray(F.SIGUNGU[s]), s);
});

test('주소 → 시/도 > 시/군/구', () => {
  const cases = [
    ['대전 서구 탄방동', '대전', '서구'],
    ['대전 서구 둔산동', '대전', '서구'],
    ['대전광역시 유성구 봉명동', '대전', '유성구'],
    ['대전', '대전', ''],
    ['대전광역시', '대전', ''],
    ['청주시 서원구', '충북', '청주시'],
    ['충청북도 청주시 흥덕구', '충북', '청주시'],
    ['청주', '충북', '청주시'],
    ['천안시 서북구 불당동', '충남', '천안시'],
    ['경기도 성남시 분당구', '경기', '성남시'],
    ['서울특별시 강남구 역삼동', '서울', '강남구'],
    ['세종특별자치시 나성동', '세종', ''],
    ['전북특별자치도 전주시 완산구', '전북', '전주시'],
    ['해운대구 우동', '부산', '해운대구'],
    ['대전서구', '대전', '서구'],
    ['서구 둔산동', '', ''],     // 서구는 여러 시에 있어 정하지 않는다
    ['', '', ''],
  ];
  for (const [raw, sido, gu] of cases) assert.deepEqual(F.parseRegion(raw), { sido, gu }, raw);
});

test('지역 필터 판정', () => {
  assert.ok(F.matchRegion('대전 서구 탄방동', { sido: '대전', gu: '서구' }));
  assert.ok(F.matchRegion('대전 서구 둔산동', { sido: '대전', gu: '' }));
  assert.ok(F.matchRegion('대전', { sido: '대전', gu: '' }));          // '대전'만 적힌 리드도 대전 전체에 포함
  assert.ok(!F.matchRegion('대전', { sido: '대전', gu: '서구' }));
  assert.ok(F.matchRegion('청주시 서원구', { sido: '충북', gu: '청주시' }));
  assert.ok(!F.matchRegion('대전 유성구', { sido: '대전', gu: '서구' }));
  assert.ok(F.matchRegion('아무 곳', { sido: '', gu: '' }));
  assert.ok(F.matchRegion('서구 둔산동', { sido: '__none', gu: '' }));
  assert.equal(F.regionLabel({ sido: '' }), '지역 전체');
  assert.equal(F.regionLabel({ sido: '대전', gu: '' }), '대전 전체');
  assert.equal(F.regionLabel({ sido: '대전', gu: '서구' }), '대전 서구');
});

test('업종 통합', () => {
  const cases = {
    '입시·보습학원(영어·수학)': '입시·보습학원',
    '입시·보습학원(수학·과학)': '입시·보습학원',
    '어학원(영어)': '어학원',
    '성인 어학원(중국어)': '어학원',
    '음악학원(피아노)': '예체능·취미학원',
    '실용음악학원': '예체능·취미학원',
    '미술학원(입시미술)': '예체능·취미학원',
    '직업훈련학원': '직업훈련학원',
    '성인 직업훈련': '직업훈련학원',
    '헬스·PT': '운동·피트니스',
    'PT': '운동·피트니스',
    'PT·피트니스': '운동·피트니스',
    '재활·체형교정 PT': '운동·피트니스',
    '필라테스': '운동·피트니스',
    '요가·필라테스': '운동·피트니스',
    '필라테스·바레': '운동·피트니스',
    '헬스·필라테스': '운동·피트니스',
    '요가·필라테스·재활': '운동·피트니스',   // 재활 필라테스는 병원이 아니다
    '인테리어': '인테리어·시공',
    '인테리어·실내건축': '인테리어·시공',
    '인테리어·리모델링': '인테리어·시공',
    '카페': '음식점·카페·주점',
    '이자카야': '음식점·카페·주점',
    '이삿짐센터': '기타',
    '': '기타',
  };
  for (const [raw, group] of Object.entries(cases)) assert.equal(F.categoryGroup(raw), group, raw);
});

test('업종 세부(2단계)와 판정', () => {
  assert.equal(F.categorySub('필라테스·바레'), '필라테스·바레');  // 원본 업종 그대로
  assert.equal(F.categorySub('미용실'), '미용실');
  assert.equal(F.categorySub(''), '(업종 없음)');
  assert.ok(F.matchCategory('아무거나', { catGroup: '', catSub: '' }));
  assert.ok(F.matchCategory('미용실', { catGroup: '기타', catSub: '미용실' }));
  assert.ok(!F.matchCategory('미용실', { catGroup: '기타', catSub: '카페' }));
  assert.equal(F.categoryLabel({ catGroup: '' }), '업종 전체');
  assert.equal(F.categoryLabel({ catGroup: '기타', catSub: '미용실' }), '미용실');
});

test('병원·의료·노무·세무·회계·법무 업종은 필터에서 뺀다 (2027-01-02)', () => {
  // 1) 묶음 버튼 목록에 병원·의원 / 전문직 묶음이 없다
  assert.ok(!F.CATEGORY_ORDER.includes('병원·의원'));
  assert.ok(!F.CATEGORY_ORDER.some((g) => /병원|전문직|노무|세무|법무/.test(g)));
  assert.equal(F.MEDICAL_ORDER, undefined);
  assert.deepEqual(F.EXCLUDED_KINDS, ['병원·의료', '노무·세무·회계·법무']);

  // 2) 제외 업종은 어느 묶음에도 안 들어간다 → 필터 버튼에 다시 뜨지 않는다
  const excluded = ['치과', '한의원', '피부과', '피부과 의원', '성형외과', '피부과·성형외과', '이비인후과', '정형외과',
    '정형외과(의원)', '안과', '내과', '내과·가정의학과', '외과·내과 의원', '소아과', '산부인과', '비뇨기과',
    '비뇨의학과·피부과 의원', '정신건강의학과', '재활의학과', '재활의학과(의원)', '동물병원', '약국', '한방병원',
    '노무사', '공인노무사', '노무법인(공인노무사)', '세무사', '세무·회계', '법무사', '변호사·법무', '변리사', '행정사',
    '세무법인 서평 대전지점'];
  for (const raw of excluded) {
    assert.equal(F.categoryGroup(raw), '', raw);
    assert.equal(F.categorySub(raw), '', raw);
    assert.equal(F.isExcluded(raw), true, raw);
    for (const g of F.CATEGORY_ORDER) assert.ok(!F.matchCategory(raw, { catGroup: g, catSub: '' }), raw + ' → ' + g);
  }
  assert.equal(F.isExcluded('미용실'), false);
  assert.equal(F.isExcluded('피부관리·에스테틱'), false);   // 미용(에스테틱)은 의료가 아니다
  assert.equal(F.isExcluded('재활·체형교정 PT'), false);
  assert.equal(F.isExcluded('반려동물 미용'), false);
  assert.equal(F.isExcluded('애견카페'), false);
  assert.equal(F.categoryGroup('피부관리·에스테틱'), '기타');
  // 3) 묶음에 안 들어가도 리드 자체는 '업종 전체'·지역·검색에선 그대로 보인다(숨기는 건 업종 묶음뿐)
  assert.ok(F.matchCategory('치과', { catGroup: '', catSub: '' }));
});
