// /team AI 무료 진단표 개편(2027-01-03) — team/audit-image.js 의 친근한 카톡 멘트·카드 모델 + team/index.html 정적 검사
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

const LABELS = { chatgpt: 'ChatGPT', gemini: 'Gemini', perplexity: 'Perplexity' };

// 서버 crm_audit.CrmAuditService.team_view() 응답 모양을 그대로 흉내 낸다.
function makeAudit(o) {
  o = o || {};
  const engines = o.engines || ['chatgpt', 'gemini', 'perplexity'];
  const per = {};
  engines.forEach((k) => {
    const e = (o.per && o.per[k]) || {};
    per[k] = {
      label: LABELS[k],
      q1: { mentioned: !!e.mentioned, rank: e.rank || null, competitors: e.competitors || [], listed_as: e.listedAs || '', sources: [], answer: '' },
      q2: { recognized: !!e.recognized, summary: e.summary || '', gaps: e.gaps || [], errors: [], sources: [], answer: '' },
    };
  });
  const mentionedCount = engines.filter((k) => per[k].q1.mentioned).length;
  const recognizedAny = engines.some((k) => per[k].q2.recognized);
  return {
    ok: true, id: 7, lead_id: 11, status: 'done', error: '',
    name: o.name || '알텍당',
    neighborhood: o.neighborhood || '대전 중구 대흥동',
    category: o.category || '음악카페',
    queries: o.queries || ['대전 중구 대흥동 음악카페 추천해줘', '알텍당 어떤 곳이야?'],
    summary: {
      engines,
      per_engine: per,
      overall: {
        mentioned_any: mentionedCount > 0, recognized_any: recognizedAny,
        mentioned_count: mentionedCount, engine_count: engines.length,
        competitors: o.competitors || [], gaps: o.gaps || [],
        official_missing: mentionedCount > 0 && !recognizedAny,
      },
      verdict: '',
    },
    results: {},
    kakao_copy: o.kakao_copy || '원장님, 에오메이트입니다. 옛 멘트 그대로',
    share_url: 'share_url' in o ? o.share_url : 'https://aeomate.kr/r/?id=AbCdEf123456',
    created_at: o.created_at || '2027-01-02T14:05:00',
    refresh_available_at: '2027-01-03T14:05',
    // 개인 정보가 섞여 들어와도 카드·멘트에는 절대 나가면 안 된다
    phone: '010-0000-0000', note: '자택 주소 대전 서구 가장로 107', owner: '최승호',
  };
}

const linesOf = (s) => s.split('\n');
const STIFF = ['상담', '보장', '계약', '구조화', 'JSON-LD', '요금', '할인', '프리미엄', '최적화', '가격'];

test('카톡 멘트 ① 미노출 0회 — 친근한 인사 + 사실 + 아까운 한 줄 + 링크, 5줄 이하', () => {
  const a = makeAudit({ competitors: ['아도니스', '덩치레코드 LP바', 'LP카페 상상'], gaps: ['영업시간', '가격'] });
  const copy = AI.buildFriendlyKakaoCopy(a);
  const lines = linesOf(copy);
  assert.ok(lines.length <= 5, `5줄 이하 (실제 ${lines.length}줄)\n${copy}`);
  assert.equal(lines[0], '안녕하세요, 알텍당 사장님!');
  assert.ok(copy.includes("방금 AI(챗GPT 등)에 '대전 중구 대흥동 음악카페 추천해줘' 물어봤는데 알텍당이 아직 안 잡히고 있더라고요"));
  assert.ok(copy.includes('(아도니스·덩치레코드 LP바 같은 곳만 먼저 뜨길래 아까워서 정리해 봤어요!)'));
  assert.ok(copy.includes('무료로 보실 수 있게 진단표 링크 남겨 드릴게요'));
  assert.equal(lines[lines.length - 1], 'https://aeomate.kr/r/?id=AbCdEf123456');
  for (const bad of STIFF) assert.ok(!copy.includes(bad), `딱딱한 영업 표현 없음: ${bad}`);
  assert.equal(copy.split('https://').length - 1, 1, '링크 1개');
});

test('카톡 멘트 ② 일부 AI만 노출 — "나오는 AI도 있고 아직 빠지는 AI도"', () => {
  const a = makeAudit({ per: { chatgpt: { mentioned: true, rank: 2 }, gemini: {}, perplexity: {} }, competitors: ['아도니스'] });
  const copy = AI.buildFriendlyKakaoCopy(a);
  assert.ok(copy.includes('알텍당이 나오는 AI도 있고 아직 빠지는 AI도 있더라고요'));
  assert.ok(copy.includes('(아도니스 같은 곳만 먼저 뜨길래 아까워서 정리해 봤어요!)'));
  assert.ok(!copy.includes('아직 안 잡히고'));
  assert.ok(linesOf(copy).length <= 5);
  assert.ok(copy.endsWith('https://aeomate.kr/r/?id=AbCdEf123456'));
  const m = AI.buildCardModel(a);
  assert.equal(m.mentionedCount, 1);
  assert.equal(m.engineCount, 3);
  assert.equal(m.anyMentioned, true);
  assert.equal(m.allMentioned, false);
});

test('카톡 멘트 ③ 전부 노출이지만 상호 조회는 아직 못 찾음 — 빠진 질문을 짚어 준다', () => {
  const a = makeAudit({ per: {
    chatgpt: { mentioned: true, rank: 1, recognized: false },
    gemini: { mentioned: true, rank: 3, recognized: false },
    perplexity: { mentioned: true, rank: 2, recognized: false },
  } });
  const copy = AI.buildFriendlyKakaoCopy(a);
  assert.ok(copy.includes('알텍당이 잘 나오고 있더라고요'));
  assert.ok(copy.includes("(그런데 '알텍당 어떤 곳이야?'라고 물으면 AI가 아직 정보를 잘 못 찾더라고요)"));
  assert.ok(!copy.includes('아직 안 잡히고'));
  assert.ok(linesOf(copy).length <= 5);
  const m = AI.buildCardModel(a);
  assert.equal(m.allMentioned, true);
  assert.equal(m.recognizedAny, false);
  assert.equal(m.officialMissing, true);
});

test('카톡 멘트 ④ 전부 노출 + AI가 알고 있음 — 담백하게 다듬을 포인트로 연결', () => {
  const a = makeAudit({ per: {
    chatgpt: { mentioned: true, rank: 1, recognized: true, summary: '대전 중구의 음악이 나오는 카페' },
    gemini: { mentioned: true, rank: 2, recognized: true },
    perplexity: { mentioned: true, rank: 1, recognized: true },
  } });
  const copy = AI.buildFriendlyKakaoCopy(a);
  assert.ok(copy.includes('알텍당이 잘 나오고 있더라고요'));
  assert.ok(copy.includes('(AI에 더 자주, 먼저 나오게 다듬을 포인트를 정리해 봤어요!)'));
  assert.ok(linesOf(copy).length <= 5);
  assert.ok(copy.includes('https://aeomate.kr/r/?id=AbCdEf123456'));
});

test('카톡 멘트 ⑤ 경쟁처가 없으면 괄호 줄을 생략한다(4줄)', () => {
  const a = makeAudit({ competitors: [] });
  const copy = AI.buildFriendlyKakaoCopy(a);
  const lines = linesOf(copy);
  assert.equal(lines.length, 4, copy);
  assert.ok(!copy.includes('같은 곳만 먼저'));
  assert.equal(lines[lines.length - 1], a.share_url);
});

test('카톡 멘트 ⑥ 링크가 없으면 서버의 기존 kakao_copy로 폴백하고, 이름도 없으면 빈 값', () => {
  const a = makeAudit({ share_url: '' });
  assert.equal(AI.buildFriendlyKakaoCopy(a), '원장님, 에오메이트입니다. 옛 멘트 그대로');
  assert.equal(AI.buildFriendlyKakaoCopy({}), '');
  assert.equal(AI.buildFriendlyKakaoCopy(null), '');
});

test('조사(이/가)는 받침에 맞춰 고른다 — 아도니스가 · 알텍당이 · 음악학원이 · 피부과가', () => {
  assert.equal(AI._josa('아도니스', '이', '가'), '가');
  assert.equal(AI._josa('알텍당', '이', '가'), '이');
  assert.equal(AI._josa('세상을 바꾸는 음악학원', '이', '가'), '이');
  assert.equal(AI._josa('피부과', '이', '가'), '가');
  assert.equal(AI._josa('LYD(주)', '이', '가'), '가');
  assert.equal(AI._josa('(주)한빛', '이', '가'), '이');
  const copy = AI.buildFriendlyKakaoCopy(makeAudit({ name: '아도니스', competitors: [] }));
  assert.ok(copy.includes('아도니스가 아직 안 잡히고 있더라고요'));
});

test('buildCardModel — 질문별 결과·핵심 숫자·경쟁처·빈 정보를 담고, 개인 정보(연락처·메모·담당)는 버린다', () => {
  const a = makeAudit({
    name: 'LYD(주)', neighborhood: '대전 둔산동', category: '인테리어',
    queries: ['대전 둔산동 인테리어 추천해줘', 'LYD(주) 어떤 곳이야?'],
    per: {
      chatgpt: { mentioned: true, rank: 3, listedAs: 'LYD디자인', competitors: ['한빛인테리어', '더집디자인'], recognized: true, summary: '대전 둔산동 인테리어 회사', gaps: ['영업시간'] },
      gemini: { mentioned: false, competitors: ['한빛인테리어'], recognized: false, gaps: ['가격', '영업시간'] },
    },
    engines: ['chatgpt', 'gemini'],
    competitors: ['한빛인테리어', '더집디자인'], gaps: ['영업시간', '가격'],
    created_at: '2027-01-02T23:40:00',
  });
  const m = AI.buildCardModel(a);
  assert.equal(m.date, '2027.01.02');
  assert.equal(m.mentionedCount, 1);
  assert.equal(m.engineCount, 2);
  assert.equal(m.allMentioned, false);
  assert.equal(m.recognizedAny, true);
  assert.equal(m.engines.length, 2);
  assert.equal(m.engines[0].label, 'ChatGPT');
  assert.equal(m.engines[0].mentioned, true);
  assert.equal(m.engines[0].rank, 3);
  assert.equal(m.engines[0].listedAs, 'LYD디자인');
  assert.equal(m.engines[0].recognized, true);
  assert.equal(m.engines[0].summary, '대전 둔산동 인테리어 회사');
  assert.deepEqual(m.competitors, ['한빛인테리어', '더집디자인']);
  assert.deepEqual(m.gaps, ['영업시간', '가격']);
  assert.equal(m.shareUrl, 'https://aeomate.kr/r/?id=AbCdEf123456');
  const blob = JSON.stringify(m);
  for (const privateBit of ['010-0000-0000', '가장로', '최승호', 'lead_id']) assert.ok(!blob.includes(privateBit), privateBit);
});

test('team/index.html — 옛 전화 대본 카드 제거 + 이미지로 저장 버튼 + 새 카톡 멘트 사용', () => {
  for (const gone of ['전화할 때 그대로 읽는 카드', 'callBox', 'auCopyScript', 'au-call', 'objection_tips', 'call_script', 'sales_card']) {
    assert.ok(!teamHtml.includes(gone), `제거 확인: ${gone}`);
  }
  assert.ok(teamHtml.includes('<script src="/team/audit-image.js"></script>'));
  assert.ok(teamHtml.includes('id="auSaveImage"') && teamHtml.includes('🖼️ 이미지로 저장'));
  assert.match(teamHtml, /<textarea class="input au-copy" id="auCopy" readonly>'\+esc\(kakaoText\)\+'<\/textarea>'/);
  assert.ok(teamHtml.includes("copyText(kakaoText,'카톡 멘트를 복사했어요')"));
  assert.ok(teamHtml.includes('TeamAuditImage.buildFriendlyKakaoCopy(a)') && teamHtml.includes("||a.kakao_copy||''"));
  assert.ok(teamHtml.includes('TeamAuditImage.saveAuditImage(a, toast)'));
  assert.ok(teamHtml.includes('.au-imgwrap{') && teamHtml.includes('.au-imgbox '));
  assert.ok(!teamHtml.includes("esc(a.kakao_copy||'')"), '옛 서버 카톡 멘트를 그대로 그리지 않는다');
});

test('team/audit-image.js — 외부 CDN 없이 Canvas 2D·공유 시트·다운로드·길게 눌러 저장 순서', () => {
  assert.ok(imageJs.includes('Canvas') || imageJs.includes('getContext'));
  assert.ok(imageJs.includes("canvas.toBlob"));
  assert.ok(imageJs.includes("canShare") && imageJs.includes("nav.share") && imageJs.includes('AbortError'));
  assert.ok(imageJs.includes("createObjectURL") && imageJs.includes("link.download = filename"));
  assert.ok(imageJs.includes('길게 눌러') && imageJs.includes('showPreview'));
  assert.ok(imageJs.includes('fonts.ready') && imageJs.includes('Pretendard Variable'));
  assert.ok(imageJs.includes('window.TeamAuditImage') || imageJs.includes('root.TeamAuditImage'));
  for (const color of ['#C84323', '#F7F3EA', '#1C1917']) assert.ok(imageJs.includes(color), color);
  assert.ok(!/html2canvas|cdn\.|https?:\/\//.test(imageJs), '외부 CDN·URL 없음');
  assert.ok(!/a\.phone|a\.note|a\.address|lead_id/.test(imageJs), '개인 정보 필드는 쓰지 않는다');
  // 결과 이미지: 1000px 폭 고정, devicePixelRatio 없이 고정 해상도
  assert.equal(AI.WIDTH, 1000);
  assert.ok(!imageJs.includes('devicePixelRatio'));
});
