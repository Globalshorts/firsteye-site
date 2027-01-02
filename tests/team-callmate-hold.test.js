// 콜메이트 통화 화면 '읽기 유지'(team/callmate.js 의 Hold) — `node --test tests/*.test.js`
// 읽는 중인 카드를 새 추천이 덮지 않고, 새 추천은 [다음 추천 보기] 칩으로 기다리는지 본다(화면 없이 판단만).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'team', 'callmate.js'), 'utf8');
const win = {};
vm.runInNewContext(src, { window: win, document: {}, navigator: {}, localStorage: {}, setTimeout, clearTimeout });
const H = win.Callmate._hold;

const CARD = '네 사장님, 요즘 손님들이 AI한테 가게를 물어보는 경우가 늘고 있어서 연락드렸어요.';
const LEN = CARD.replace(/[\s.,]/g, '').length;
// 상대 질문이 끝나고(1) 추천 1번이 완성돼 화면에 떠 있는 상태
function reading() {
  const h = H.create(10);
  H.them(h, '그게 뭐 하는 건데요', true, 1000);
  H.show(h, 1, false, LEN);
  return h;
}

test('① 내가 읽는 중 상대 맞장구 → 문장 유지', () => {
  const h = reading();
  H.me(h, '네 사장님 요즘', false, 2000);                 // 읽기 시작 → 잠금
  assert.equal(h.on, true);
  H.me(h, '네 사장님 요즘 손님들이', true, 3000);           // 살짝 절어서 내 말이 한 번 끊겼다
  assert.equal(H.them(h, '아 네', true, 3200), false);     // 맞장구로는 풀리지 않는다
  assert.equal(h.on, true);
  assert.equal(H.waits(h, 2), true);                       // 맞장구에 대한 새 추천이 와도 카드를 덮지 않는다
  assert.equal(H.waits(h, 1), false);                      // 지금 카드의 이어지는 조각은 그대로 채운다
});

test('② 내가 읽는 중 새 본 질문 → 대기 칩, 누르면 교체', () => {
  const h = reading();
  H.me(h, '네 사장님 요즘 손님들이', false, 2000);
  assert.equal(H.them(h, '근데 그거 얼마예요', true, 2500), false);   // 내가 말하는 중에 끝난 상대 말 — 풀지 않는다
  H.me(h, '네 사장님 요즘 손님들이 AI한테', true, 3000);
  assert.equal(H.waits(h, 2), true);                       // 새 추천은 칩으로
  H.tap(h);                                                // 칩을 누른다
  assert.equal(H.waits(h, 2), false);
  H.show(h, 2, false, 30);
  assert.equal(h.read, 0);                                 // 새 카드는 처음부터 읽는다
});

test('내 말이 끝난 뒤 상대가 제대로 말하면 잠금이 풀리고, 답을 기다리는 동안은 잠그지 않는다', () => {
  const h = reading();
  H.me(h, '네 사장님', false, 2000);
  H.me(h, '네 사장님 요즘 손님들이', true, 3000);
  assert.equal(H.them(h, '아 그래서 그게 얼마인데요', true, 5000), true);
  assert.equal(H.waits(h, 2), false);
  H.me(h, '음', false, 5500);                              // 답을 기다리며 낸 소리 — 잠그지 않는다
  assert.equal(h.on, false);
  assert.equal(H.waits(h, 2), false);
});

test('카드를 거의 다 읽은 뒤의 짧은 대답은 잠금을 푼다', () => {
  const h = reading();
  H.me(h, CARD, false, 2000);
  H.me(h, CARD, true, 6000);                               // 다 읽었다
  assert.equal(H.them(h, '네', true, 6500), true);
  assert.equal(h.on, false);
});

test('임시 문구(bridge)는 완성된 문장 위에 그리지 않는다', () => {
  assert.match(src, /function showBridge\(m\) \{[\s\S]*?if \(C\.hold\.full\) return;[\s\S]*?setText\('cmAns', t\);/);
  const h = H.create(10);
  assert.equal(h.full, true);                              // 첫 인사 카드도 완성된 문장이다
  H.show(h, 1, true, 5);
  assert.equal(h.full, false);                             // 글자가 오는 중일 때만 덮을 수 있다
  H.show(h, 1, false, 20);
  assert.equal(h.full, true);
});

// 화면 함수까지 — 가짜 화면 요소로 showSuggest·showBridge·자막 처리를 그대로 돌려 본다
function screen() {
  const els = {};
  const doc = { getElementById: (id) => els[id] || (els[id] = { textContent: '', className: '', hidden: false }) };
  const w = {};
  const hooked = src.replace('root.Callmate = {', 'root.__t = { showSuggest: showSuggest, showBridge: showBridge, onTalk: onTalk, showNext: showNext, start: function () { C = { seq: 0, ans: 0, suggested: true, caps: [], live: { me: \'\', them: \'\' }, next: null, hold: Hold.create(20) }; } }; root.Callmate = {');
  assert.notEqual(hooked, src);
  vm.runInNewContext(hooked, { window: w, document: doc, navigator: {}, localStorage: {}, setTimeout, clearTimeout });
  w.__t.start();
  els.cmNext = { hidden: true }; els.cmCard = { className: 'cm-card' }; els.cmAns = { textContent: '', className: 'cm-ans' };
  return { t: w.__t, els };
}
const say = (t, who, text, final) => t.onTalk({ type: 'transcript', who, text, final });

test('화면: 읽는 중 맞장구·새 질문의 추천은 칩으로만, 임시 문구는 완성 문장을 덮지 않는다', () => {
  const { t, els } = screen();
  say(t, 'them', '그게 뭐 하는 건데요', true);
  t.showSuggest({ seq: 1, answer: CARD, question: '', source: 'llm' }, false);
  assert.equal(els.cmAns.textContent, CARD);
  say(t, 'me', '네 사장님 요즘', false);
  say(t, 'me', '네 사장님 요즘 손님들이', true);                      // 절었다
  say(t, 'them', '아 네', true);                                    // ① 맞장구
  t.showBridge({ seq: 2, text: '아, 네.' });
  t.showSuggest({ seq: 2, answer: '맞장구에 대한 새 추천', question: '' }, true);
  t.showSuggest({ seq: 2, answer: '맞장구에 대한 새 추천입니다', question: '' }, false);
  assert.equal(els.cmAns.textContent, CARD);                         // 문장 유지
  assert.equal(els.cmAns.className, 'cm-ans');
  assert.equal(els.cmNext.hidden, false);                            // 칩 하나로 대기
  say(t, 'me', '손님들이 AI한테', false);
  say(t, 'them', '근데 그거 얼마예요', true);                        // ② 읽는 중 새 본 질문
  t.showSuggest({ seq: 3, answer: '요금은 월 7만원부터예요.', question: '' }, false);
  assert.equal(els.cmAns.textContent, CARD);
  t.showNext();                                                      // 칩을 누른다
  assert.equal(els.cmAns.textContent, '요금은 월 7만원부터예요.');    // 가장 새 추천으로 교체
  assert.equal(els.cmNext.hidden, true);
});

test('화면: 내 말이 끝난 뒤 상대 말이 끝나면 기다리던 추천이 올라온다', () => {
  const { t, els } = screen();
  t.showSuggest({ seq: 1, answer: CARD, question: '' }, false);
  say(t, 'me', '네 사장님', false);
  t.showSuggest({ seq: 2, answer: '다음 추천', question: '' }, false);
  assert.equal(els.cmAns.textContent, CARD);
  say(t, 'me', '네 사장님 요즘 손님들이', true);
  say(t, 'them', '아 그래서 어떻게 하는 건데요', true);
  assert.equal(els.cmAns.textContent, '다음 추천');
  t.showSuggest({ seq: 3, answer: '새 답', question: '' }, true);     // 풀린 뒤에는 바로 바뀐다
  assert.equal(els.cmAns.textContent, '새 답');
});
