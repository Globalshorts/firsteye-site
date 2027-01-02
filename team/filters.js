// /team 지역·업종 필터 규칙(2026-12-21) — 화면(team/index.html)과 테스트(tests/team-filters.test.js)가 같이 쓴다.
// DB 원본(l.region·l.category)은 그대로 두고, 화면에서 고를 '시/도 > 시/군/구'와 '통합 업종'으로만 묶는다.
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- 지역: 전국 17개 시/도 > 시/군/구
  // 도 지역은 '시/군'까지(청주시 서원구 → 충북 > 청주시). 인천은 2026-07-01 행정체제 개편(제물포구·영종구·검단구) 반영.
  var SIDO_ORDER = ['서울', '경기', '인천', '대전', '세종', '충남', '충북', '부산', '대구', '광주', '울산', '강원', '전북', '전남', '경북', '경남', '제주'];
  var SIGUNGU = {
    '서울': ['강남구', '강동구', '강북구', '강서구', '관악구', '광진구', '구로구', '금천구', '노원구', '도봉구', '동대문구', '동작구', '마포구',
      '서대문구', '서초구', '성동구', '성북구', '송파구', '양천구', '영등포구', '용산구', '은평구', '종로구', '중구', '중랑구'],
    '경기': ['가평군', '고양시', '과천시', '광명시', '광주시', '구리시', '군포시', '김포시', '남양주시', '동두천시', '부천시', '성남시', '수원시',
      '시흥시', '안산시', '안성시', '안양시', '양주시', '양평군', '여주시', '연천군', '오산시', '용인시', '의왕시', '의정부시', '이천시', '파주시',
      '평택시', '포천시', '하남시', '화성시'],
    '인천': ['강화군', '검단구', '계양구', '남동구', '미추홀구', '부평구', '서구', '연수구', '영종구', '옹진군', '제물포구'],
    '대전': ['대덕구', '동구', '서구', '유성구', '중구'],
    '세종': [],
    '충남': ['계룡시', '공주시', '금산군', '논산시', '당진시', '보령시', '부여군', '서산시', '서천군', '아산시', '예산군', '천안시', '청양군',
      '태안군', '홍성군'],
    '충북': ['괴산군', '단양군', '보은군', '영동군', '옥천군', '음성군', '제천시', '증평군', '진천군', '청주시', '충주시'],
    '부산': ['강서구', '금정구', '기장군', '남구', '동구', '동래구', '부산진구', '북구', '사상구', '사하구', '서구', '수영구', '연제구', '영도구',
      '중구', '해운대구'],
    '대구': ['군위군', '남구', '달서구', '달성군', '동구', '북구', '서구', '수성구', '중구'],
    '광주': ['광산구', '남구', '동구', '북구', '서구'],
    '울산': ['남구', '동구', '북구', '울주군', '중구'],
    '강원': ['강릉시', '고성군', '동해시', '삼척시', '속초시', '양구군', '양양군', '영월군', '원주시', '인제군', '정선군', '철원군', '춘천시',
      '태백시', '평창군', '홍천군', '화천군', '횡성군'],
    '전북': ['고창군', '군산시', '김제시', '남원시', '무주군', '부안군', '순창군', '완주군', '익산시', '임실군', '장수군', '전주시', '정읍시', '진안군'],
    '전남': ['강진군', '고흥군', '곡성군', '광양시', '구례군', '나주시', '담양군', '목포시', '무안군', '보성군', '순천시', '신안군', '여수시',
      '영광군', '영암군', '완도군', '장성군', '장흥군', '진도군', '함평군', '해남군', '화순군'],
    '경북': ['경산시', '경주시', '고령군', '구미시', '김천시', '문경시', '봉화군', '상주시', '성주군', '안동시', '영덕군', '영양군', '영주시',
      '영천시', '예천군', '울릉군', '울진군', '의성군', '청도군', '청송군', '칠곡군', '포항시'],
    '경남': ['거제시', '거창군', '고성군', '김해시', '남해군', '밀양시', '사천시', '산청군', '양산시', '의령군', '진주시', '창녕군', '창원시',
      '통영시', '하동군', '함안군', '함양군', '합천군'],
    '제주': ['서귀포시', '제주시']
  };
  // 시/도 이름의 여러 표기 → 짧은 이름
  var SIDO_ALIAS = {
    '서울특별시': '서울', '서울시': '서울', '부산광역시': '부산', '부산시': '부산', '대구광역시': '대구', '대구시': '대구',
    '인천광역시': '인천', '인천시': '인천', '광주광역시': '광주', '대전광역시': '대전', '대전시': '대전', '울산광역시': '울산', '울산시': '울산',
    '세종특별자치시': '세종', '세종시': '세종', '경기도': '경기', '강원도': '강원', '강원특별자치도': '강원',
    '충청북도': '충북', '충청남도': '충남', '전라북도': '전북', '전북특별자치도': '전북', '전라남도': '전남',
    '경상북도': '경북', '경상남도': '경남', '제주도': '제주', '제주특별자치도': '제주'
  };
  SIDO_ORDER.forEach(function (s) { SIDO_ALIAS[s] = s; });

  // 시/도 없이 적힌 시/군/구 → 시/도(이름이 한 곳에만 있을 때만. '서구'·'중구'·'고성군'처럼 여러 곳에 있으면 정하지 않는다)
  var OWNER = {};
  SIDO_ORDER.forEach(function (sido) {
    SIGUNGU[sido].forEach(function (g) { (OWNER[g] = OWNER[g] || []).push(sido); });
  });
  // '광주시'는 경기 광주시뿐이지만 '광주'만 적으면 광주광역시로 본다(시/도 이름이 먼저)

  function stripSuffix(name) { return name.replace(/(시|군|구)$/, ''); }

  function findGu(sido, token) {
    var list = SIGUNGU[sido] || [];
    if (list.indexOf(token) >= 0) return token;
    // '청주' → '청주시', '해운대' → '해운대구' (끝 글자 없이 적은 경우)
    for (var i = 0; i < list.length; i++) {
      if (stripSuffix(list[i]) === token && token.length >= 2) return list[i];
    }
    return '';
  }

  function parseRegion(raw) {
    var text = String(raw || '').replace(/[(),·]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return { sido: '', gu: '' };
    var tokens = text.split(' ');
    var sido = '';
    var start = 0;
    for (var i = 0; i < tokens.length && i < 2; i++) {
      var t = SIDO_ALIAS[tokens[i]];
      if (t) { sido = t; start = i + 1; break; }
    }
    // '대전서구' 처럼 붙여 쓴 경우
    if (!sido) {
      for (var k = 0; k < SIDO_ORDER.length; k++) {
        var s = SIDO_ORDER[k];
        if (tokens[0].indexOf(s) === 0 && tokens[0].length > s.length) {
          var rest = tokens[0].slice(s.length);
          if (findGu(s, rest)) { return { sido: s, gu: findGu(s, rest) }; }
        }
      }
    }
    if (sido) {
      for (var j = start; j < tokens.length; j++) {
        var gu = findGu(sido, tokens[j]);
        if (gu) return { sido: sido, gu: gu };
      }
      return { sido: sido, gu: '' };
    }
    // 시/도가 빠진 주소: 시/군/구 이름이 한 곳에만 있으면 그 시/도
    for (var m = 0; m < tokens.length; m++) {
      var tok = tokens[m];
      var cands = OWNER[tok] || [];
      if (!cands.length && tok.length >= 2) {
        ['시', '군', '구'].forEach(function (suf) { if (!cands.length && OWNER[tok + suf]) cands = OWNER[tok + suf]; });
        if (cands.length) tok = findGu(cands[0], tok);
      }
      if (cands.length === 1) return { sido: cands[0], gu: tok };
    }
    return { sido: '', gu: '' };
  }

  // ---------------------------------------------------------------- 업종: 원본 문자열 → 통합 업종(+세부)
  // 순서가 중요: '성인 어학원(중국어)'는 '국어'(입시) 보다 어학원을, '미술학원(입시미술)'은 입시보다 예체능을 먼저 본다.
  //
  // [2027-01-02 승호 지시] 병원·의료(치과·한의원·약국·동물병원 포함)와 노무·세무·회계·법무는 영업 대상에서 뺀다.
  //   DB(stores)에서 지우고, 화면 업종 필터의 묶음 목록에서도 뺐다('병원·의원'·'전문직(노무·세무·법무)' 없음).
  //   EXCLUDED_RULES 는 그 뒤에도 DB에 남은 리드(접촉 이력이 있어 일단 보류한 것)가 업종 필터에 다시 뜨지 않게 하는 방어다:
  //   categoryGroup()·categorySub() 가 제외 업종에 ''를 돌려주므로 어떤 묶음 버튼에도, 세부 업종 버튼에도 안 잡힌다.
  //   리드 자체는 목록(전체 보기)·지역 필터·검색에는 그대로 보인다 — 숨기는 것은 '업종 묶음'뿐이다.
  var EXCLUDED_RULES = [
    ['병원·의료', /병원|의원|치과|한의원|한의|한방|약국|동물병원|수의|성형외과|피부과|안과|이비인후과|이비인후|정형외과|소아과|소아청소년과|내과|외과|산부인과|비뇨기과|비뇨의학과|신경과|정신건강의학과|정신건강|가정의학|재활의학과/],
    ['노무·세무·회계·법무', /노무|세무|회계|법무|변호사|변리사|행정사|법무사|관세사|감정평가/]
  ];
  var CATEGORY_RULES = [
    ['운동·피트니스', /PT|피티|필라테스|요가|헬스|피트니스|바레|크로스핏|체형\s*교정|GYM/i],
    ['어학원', /어학|영어학원|외국어|회화|토익|중국어|일본어|영어\s*유치원/],
    ['예체능·취미학원', /음악|피아노|실용음악|보컬|드럼|기타학원|미술|입시미술|댄스|발레|웹툰|태권도|무술|주짓수|복싱|수영|바둑|서예/],
    ['입시·보습학원', /입시|보습|공부방|교습소|수학학원|국어|논술|과학학원|관리형\s*독서실/],
    ['직업훈련학원', /직업|자격증|컴퓨터학원|IT\s*학원|코딩|요리학원|제과제빵|미용학원|평생교육/],
    ['인테리어·시공', /인테리어|실내\s*건축|리모델링|시공|도배|타일|욕실|창호|목공/],
    ['음식점·카페·주점', /음식|식당|카페|커피|주점|술집|포차|호프|이자카야|베이커리|빵집|레스토랑|맛집|치킨|고기|분식|한식|일식|중식|양식|횟집|bar$/i]
  ];
  // 화면 버튼 순서(판정 순서와 따로)
  var CATEGORY_ORDER = ['입시·보습학원', '어학원', '예체능·취미학원', '직업훈련학원', '운동·피트니스',
    '인테리어·시공', '음식점·카페·주점', '기타'];
  var EXCLUDED_KINDS = EXCLUDED_RULES.map(function (r) { return r[0]; });

  // 제외 업종이면 그 종류('병원·의료' / '노무·세무·회계·법무'), 아니면 ''
  function excludedKind(raw) {
    var text = String(raw || '').trim();
    if (!text) return '';
    for (var i = 0; i < EXCLUDED_RULES.length; i++) {
      if (EXCLUDED_RULES[i][1].test(text)) return EXCLUDED_RULES[i][0];
    }
    return '';
  }
  function isExcluded(raw) { return !!excludedKind(raw); }

  function categoryGroup(raw) {
    var text = String(raw || '').trim();
    if (!text) return '기타';
    if (isExcluded(text)) return '';  // 제외 업종 — 어느 묶음에도 넣지 않는다(필터에 병원·전문직 묶음이 다시 생기지 않게)
    for (var i = 0; i < CATEGORY_RULES.length; i++) {
      if (CATEGORY_RULES[i][1].test(text)) return CATEGORY_RULES[i][0];
    }
    return '기타';
  }

  // 2단계 세부: 원본 업종 문자열 그대로(제외 업종은 '' — 세부 버튼에도 안 나온다)
  function categorySub(raw) {
    var text = String(raw || '').trim();
    if (isExcluded(text)) return '';
    return text || '(업종 없음)';
  }

  // ---------------------------------------------------------------- 필터 판정
  // f = {sido, gu, catGroup, catSub} — 빈 값은 '전체'
  function matchRegion(raw, f) {
    if (!f.sido) return true;
    var p = parseRegion(raw);
    if (f.sido === '__none') return !p.sido;
    if (p.sido !== f.sido) return false;
    return !f.gu || p.gu === f.gu;
  }
  function matchCategory(raw, f) {
    if (!f.catGroup) return true;
    if (categoryGroup(raw) !== f.catGroup) return false;
    return !f.catSub || categorySub(raw) === f.catSub;
  }
  function regionLabel(f) {
    if (!f.sido) return '지역 전체';
    if (f.sido === '__none') return '지역 미상';
    return f.gu ? f.sido + ' ' + f.gu : f.sido + ' 전체';
  }
  function categoryLabel(f) {
    if (!f.catGroup) return '업종 전체';
    return f.catSub ? f.catSub : f.catGroup;
  }

  var api = {
    SIDO_ORDER: SIDO_ORDER, SIGUNGU: SIGUNGU, CATEGORY_ORDER: CATEGORY_ORDER,
    EXCLUDED_KINDS: EXCLUDED_KINDS, excludedKind: excludedKind, isExcluded: isExcluded,
    parseRegion: parseRegion, categoryGroup: categoryGroup, categorySub: categorySub,
    matchRegion: matchRegion, matchCategory: matchCategory, regionLabel: regionLabel, categoryLabel: categoryLabel
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TeamFilters = api;
})(typeof window !== 'undefined' ? window : this);
