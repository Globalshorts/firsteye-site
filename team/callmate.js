// 콜메이트(CALLMATE) — /team 안에서 바로 거는 AI 코칭 통화(2026-12-23, 1단계 MVP)
// 브라우저(JsSIP) → 한국AI통신으로 발신, 양측 소리를 따로 코파일럿 서버로 보내 자막·추천 답변을 받는다.
// window.CALLMATE_URL 이 비어 있으면 아무것도 하지 않는다(버튼도 안 보인다). 기존 tel: 전화 버튼과는 별개다.
(function (root) {
  'use strict';

  var JSSIP_SRC = '/team/vendor/jssip-3.10.1.min.js';
  var RATE = 16000;            // 서버(Deepgram)로 보내는 표본화 주파수
  var HANG_MS = 900;           // 말이 멈춘 뒤 이만큼 더 보내고(문장 끝 판정용) 전송을 멈춘다
  var VAD = { me: 0.016, them: 0.010 };   // 이 크기보다 작은 소리(무음·잡음)는 보내지 않는다
  var C = null;                // 진행 중인 통화 1건
  var SIP_STOP = { timer: null, at: 0, ua: null, done: true, after: [] };   // SIP 소켓은 BYE/CANCEL 이 나갈 시간을 주고 닫는다

  function base() { return String(root.CALLMATE_URL || '').replace(/\/+$/, ''); }
  function enabled() { return /^https:\/\//.test(base()) || /^http:\/\/(127\.0\.0\.1|localhost)/.test(base()); }
  function $(id) { return document.getElementById(id); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // ------------------------------------------------------------------ 읽기 유지(2027-01-02)
  // 읽는 중인 카드는 새 추천이 덮지 않는다 — 새 추천은 카드 아래 [다음 추천 보기] 칩 하나로 기다린다.
  //  · 잠금: 내 말 자막이 오면(내가 말하기 시작) 지금 카드를 잠근다. 상대 말이 막 끝나 답을 기다리는 동안(DUE_MS)은 잠그지 않는다.
  //  · 해제: 내 말이 멈춘 뒤 상대 말이 끝났을 때 — 상대 말이 4글자 이상이거나, 내가 카드를 거의 다 읽었으면(READ_DONE). 또는 칩을 눌렀을 때.
  //  · 같은 추천의 이어지는 조각·완성본은 잠겨 있어도 그대로 채운다(새 버전만 기다린다).
  // 화면을 건드리지 않는 판단만 모았다(tests/team-callmate-hold.test.js).
  var DUE_MS = 6000, READ_DONE = 0.6;
  function letters(t) { return String(t == null ? '' : t).replace(/[\s.,!?~…·"'()\-]+/g, '').length; }
  var Hold = {
    create: function (len) { return { on: false, shown: 0, full: true, len: len || 0, read: 0, meLive: false, dueAt: 0 }; },
    me: function (h, text, final, now) {            // 내 말 자막
      if (!text) return;
      h.meLive = !final;
      if (final) h.read += letters(text);
      if (!(h.dueAt && now - h.dueAt < DUE_MS)) h.on = true;
    },
    them: function (h, text, final, now) {          // 상대 말 자막 — 잠금을 풀었으면 true
      if (!final || h.meLive) return false;
      if (letters(text) < 4 && h.read < h.len * READ_DONE) return false;   // 읽는 도중의 짧은 맞장구
      h.on = false; h.dueAt = now;
      return true;
    },
    waits: function (h, rv) { return h.on && rv > h.shown; },                // 이 추천은 칩으로 기다려야 하는가
    show: function (h, rv, partial, len) {          // 카드에 그렸다
      if (rv > h.shown) h.read = 0;
      h.shown = rv; h.full = !partial; h.len = len; h.dueAt = 0;
    },
    tap: function (h) { h.on = false; }
  };

  var CSS = '' +
    '.cm{position:fixed;inset:0;z-index:80;background:rgba(24,32,51,.55);display:flex;align-items:flex-end;justify-content:center}' +
    '.cm[hidden]{display:none}' +
    '.cm-box{width:100%;max-width:640px;max-height:96dvh;overflow-y:auto;overflow-x:hidden;background:#FFFCF8;border-radius:18px 18px 0 0;padding:14px 16px calc(16px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:10px}' +
    '@media(min-width:760px){.cm{align-items:center}.cm-box{border-radius:18px}}' +
    '.cm-top{display:flex;align-items:center;gap:10px;min-width:0}' +
    '.cm-top h2{flex:1;min-width:0;font-size:17px;color:#1E305E;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.cm-state{flex:none;display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:800;color:#8a6a1f;background:#fbf0cf;border-radius:999px;padding:5px 11px;font-variant-numeric:tabular-nums}' +
    '.cm-state .dot{display:none;width:8px;height:8px;border-radius:50%;background:#2f9e62}' +
    '.cm-state.on{color:#2b6a4c;background:#e7f4ed}.cm-state.on .dot{display:inline-block;animation:cmPulse 1.6s ease-in-out infinite}' +
    '.cm-state.bad{color:#9a3b34;background:#fcebea}' +
    '@keyframes cmPulse{50%{opacity:.35}}' +
    '@media(prefers-reduced-motion:reduce){.cm-state.on .dot{animation:none}}' +
    '.cm-call{display:flex;flex-direction:column;gap:10px;min-height:calc(96dvh - 34px - env(safe-area-inset-bottom))}' +
    '.cm-goal{align-self:flex-start;max-width:100%;font-size:12px;font-weight:700;color:#5B6476;background:#f1ede4;border-radius:999px;padding:4px 11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.cm-ops{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:12px;font-weight:700;color:#8b92a1;min-width:0}' +
    '.cm-ops button{min-height:28px;padding:2px 10px;border-radius:999px;border:1px solid #e7e2d8;background:#fff;font-size:12px;font-weight:700;color:#5B6476}' +
    '.cm-ops button[aria-pressed="true"]{background:#1E305E;border-color:#1E305E;color:#fff}' +
    '.cm-ops.fixed button{display:none}.cm-ops.fixed button[aria-pressed="true"]{display:inline-block;pointer-events:none;background:#f1ede4;border-color:#f1ede4;color:#5B6476}' +
    '.cm-meta{display:flex;align-items:center;gap:6px 8px;flex-wrap:wrap;min-width:0}' +
    '.cm-ov{font-size:11.5px;font-weight:800;color:#5a4300;background:#ffd95a;border-radius:999px;padding:3px 9px;white-space:nowrap}' +
    '.cm-ov[hidden]{display:none}' +
    '.cm-ov:not([hidden])~.cm-speed{display:none}' +      // 좁은 화면에서 넘치지 않게, 겹침 배지가 뜬 동안 속도 표시는 잠시 숨긴다
    '.cm-card{flex:1 1 auto;background:#1E305E;color:#fff;border-radius:18px;padding:16px 17px 18px;min-height:44dvh;min-width:0;display:flex;flex-direction:column}' +
    '.cm-row1{display:flex;align-items:center;gap:8px;margin-bottom:10px;min-height:24px}' +
    '.cm-pill{display:inline-flex;align-items:center;font-size:12px;font-weight:800;color:#3a2c08;background:#d9b962;border-radius:999px;padding:3px 10px;white-space:nowrap}' +
    '.cm-speed{margin-left:auto;font-size:11.5px;font-weight:700;color:#dfe5f3;background:rgba(255,255,255,.14);border-radius:999px;padding:3px 9px;white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '.cm-speed:empty{display:none}' +
    '.cm-ans{font-size:22.5px;line-height:1.45;font-weight:800;color:#fff;overflow-wrap:anywhere;margin:0}' +
    '.cm-ans.cm-bridge,.cs-ans.cm-bridge{opacity:.72;color:#c6cde0;font-weight:700}' +
    '.cm-qwrap{margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.18)}' +
    '.cm-qwrap[hidden]{display:none}' +
    '.cm-qwrap .cm-pill{font-size:11.5px;padding:2px 9px;margin-bottom:6px}' +
    '.cm-next{align-self:flex-start;margin-top:12px;border:0;border-radius:999px;padding:9px 16px;font:inherit;font-size:14.5px;font-weight:800;color:#1E305E;background:#f3e6c6;cursor:pointer}' +
    '.cm-next[hidden]{display:none}' +
    '.cm-q{font-size:17px;line-height:1.5;font-weight:700;color:#f3e6c6;overflow-wrap:anywhere;margin:0}' +
    '.cm-card.end{background:#7c2f29}' +
    '.cm-cap{display:flex;flex-direction:column;gap:6px;min-height:64px;min-width:0}' +
    '.cm-cap:empty::before{content:"상대가 말하면 여기에 받아쓴 글이 나와요";color:#9aa0ad;font-size:13px;padding:6px 2px}' +
    '.cm-b{max-width:86%;min-width:0;display:flex;flex-direction:column;align-items:flex-start}' +
    '.cm-b.me{align-self:flex-end;align-items:flex-end}' +
    '.cm-b small{font-size:10.5px;font-weight:700;color:#9aa0ad;margin:0 6px 1px}' +
    '.cm-b span{font-size:14px;line-height:1.5;color:#182033;background:#F1F2F4;border-radius:14px 14px 14px 4px;padding:7px 11px;overflow-wrap:anywhere}' +
    '.cm-b.me span{background:#EAEFF7;border-radius:14px 14px 4px 14px}' +
    '.cm-b.live{opacity:.65}' +
    '.cm-foot{margin-top:auto;display:flex;flex-direction:column;gap:9px;position:sticky;bottom:calc(-16px - env(safe-area-inset-bottom));background:#FFFCF8;padding:8px 0 calc(16px + env(safe-area-inset-bottom));margin-bottom:calc(-16px - env(safe-area-inset-bottom));z-index:1}' +
    '@media(max-height:640px){.cm-card{min-height:34dvh;padding:13px 15px 14px}.cm-ans{font-size:21px}.cm-cap .cm-b:nth-last-child(n+3){display:none}}' +
    '.cm-note{font-size:12.5px;line-height:1.5;color:#8a6a1f;background:#fbf3e2;border-radius:10px;padding:7px 10px}' +
    '.cm-note:empty{display:none}' +
    '.cm-sw{display:flex;align-items:center;gap:10px;font-size:14px;font-weight:700;color:#1E305E;padding:2px 2px}' +
    '.cm-sw small{font-size:11.5px;font-weight:500;color:#8b92a1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.cm-sw input{-webkit-appearance:none;appearance:none;flex:none;margin:0 0 0 auto;width:48px;height:28px;border-radius:999px;background:#d7dbe3;position:relative;transition:background .18s;cursor:pointer}' +
    '.cm-sw input::after{content:"";position:absolute;top:2px;left:2px;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .18s}' +
    '.cm-sw input:checked{background:#2f9e62}.cm-sw input:checked::after{transform:translateX(20px)}' +
    '.cm-sw input:focus-visible{outline:2px solid #B08C42;outline-offset:2px}' +
    '.cm-ctl{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:8px}' +
    '.cm-btn{min-height:52px;border-radius:14px;font-size:15.5px;font-weight:800;border:1px solid #e7e2d8;background:#fff;color:#1E305E}' +
    '.cm-btn.hang{background:#b3392f;border-color:#b3392f;color:#fff}.cm-btn.on{background:#1E305E;color:#fff;border-color:#1E305E}' +
    '.cm-btn.gold{background:#B08C42;border-color:#B08C42;color:#fff}.cm-btn:disabled{opacity:.5}' +
    '.cm-fine{font-size:11.5px;line-height:1.5;color:#9aa0ad;text-align:center}.cm-fine[hidden]{display:none}' +
    '.cm-sum h3{font-size:15px;color:#1E305E;margin:0 0 8px}' +
    '.cm-res{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}' +
    '.cm-res button{padding:8px 13px;border-radius:999px;border:1px solid #e7e2d8;background:#fff;font-size:13.5px;font-weight:700;color:#5B6476}' +
    '.cm-res button[aria-pressed="true"]{background:#1E305E;border-color:#1E305E;color:#fff}' +
    '.cm-sum textarea,.cm-sum input{width:100%;border:1px solid #e7e2d8;border-radius:12px;background:#fff;padding:11px 12px;font-size:16px;line-height:1.5;color:#182033;-webkit-appearance:none;appearance:none}' +
    '.cm-sum textarea{min-height:118px;resize:vertical}.cm-sum input{height:48px;margin-top:4px}' +
    '.cm-sum label{display:block;font-size:12.5px;font-weight:700;color:#5B6476;margin:10px 0 0}' +
    '.cm-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:8px;margin-top:12px}';

  // ------------------------------------------------------------------ 첫 마디(오프닝) 후보 — 맞춤(업체 메모) / A / B / C
  // 업종별 호칭 — 병원·치과·한의원·피부과·안과·의원·클리닉·학원·유치원 → 원장님, 세무·법무·노무·인테리어·건축·컨설팅·부동산 → 대표님, 그 밖(네일·미용·카페·식당·헬스·PT·공방·매장) → 사장님
  var HONOR_DIRECTOR = /병원|의원|치과|한의원|한의|한방|클리닉|피부과|안과|이비인후과|정형외과|내과|외과|소아과|산부인과|비뇨기과|재활의학|정신건강|요양|학원|교습소|공부방|독서실|유치원|어린이집/;
  var HONOR_REP = /세무|회계|법무|법률|변호사|노무|특허|감정평가|관세|컨설팅|인테리어|건설|건축|시공|제조|공장|부동산|공인중개/;
  // 오프닝 {업종}: 업체의 category를 입으로 말하기 좋은 다섯 말(치과·한의원·학원·병원·업체)로 줄인다. 순서 중요(한의원→치과→학원→병원)
  var INDUSTRY = [
    [/한의원|한의|한방/, '한의원'],
    [/치과/, '치과'],
    [/학원|교습소|공부방|독서실/, '학원'],
    [/병원|의원|클리닉/, '병원']
  ];
  function industryOf(category) {
    var c = String(category || '');
    for (var i = 0; i < INDUSTRY.length; i++) { if (INDUSTRY[i][0].test(c)) return INDUSTRY[i][1]; }
    return '업체';
  }
  function honorOf(lead) {
    var c = String((lead && lead.category) || '');
    if (HONOR_DIRECTOR.test(c)) return '원장님';
    if (HONOR_REP.test(c)) return '대표님';
    return '사장님';
  }
  // ① 연결 직후 인사 + 통화 허락 — 담백하게, 쿠션어 없이
  function greeting(lead) {
    return honorOf(lead) + ', 안녕하세요. 에오메이트입니다. 잠시 통화 가능하실까요?';
  }
  // ② 업무 얘기 꺼낼 때 — 쿠션어 + 브리핑 훅(맞춤은 '첫 한 마디' 앞에 쿠션어만 붙인다)
  function openers(lead, custom) {
    var cat = String(lead.category || '');
    var hon = honorOf(lead);
    var ind = industryOf(cat);
    var list = [];
    if (custom) list.push({ id: 'custom', label: '맞춤', text: '제가 이런 걸 왜 여쭤보냐면요 — ' + custom });
    list.push({ id: 'A', label: 'A', text: '혹시 ' + hon + ', ' + ind + ' 이름이 AI에 안 뜨는 거 아셨어요?' });
    list.push({ id: 'B', label: 'B', text: '제가 이런 걸 왜 여쭤보냐면요 — 요즘 손님들이 AI에 ' + ind + ' 물어보는 거 느끼세요?' });
    list.push({ id: 'C', label: 'C', text: '부담 없으시면 여쭤볼게요. ' + ind + ' 홍보는 블로그만 해도 된다고 생각하시죠? 저는 좀 다르게 봐서 연락드렸어요.' });
    return list;
  }
  // 맞춤 문구가 있으면 그것부터. 없으면 A → B → C 를 통화마다 돌려 가며 기본으로(유형별 표본이 고르게 쌓이게)
  function defaultOpener(list) {
    if (list[0].id === 'custom') return 'custom';
    var n = 0;
    try { n = (parseInt(localStorage.getItem('cm_op_turn') || '0', 10) || 0) % 3; localStorage.setItem('cm_op_turn', String(n + 1)); } catch (e) { n = 0; }
    return ['A', 'B', 'C'][n];
  }
  function pickOpener(id) {
    if (!C) return;
    var hit = C.openers.filter(function (o) { return o.id === id; })[0];
    if (!hit) return;
    C.openerId = id; C.opener = hit.text;
    [].forEach.call(document.querySelectorAll('#cmOps button'), function (b) { b.setAttribute('aria-pressed', b.dataset.op === id ? 'true' : 'false'); });
    if (!C.suggested) { var qw = $('cmQWrap'); if (qw) qw.hidden = false; setText('cmQ', hit.text); }   // ① 인사는 그대로, ② 업무 전환 문구만 바뀌다
    wsSend({ type: 'opener', id: id });
  }

  function ensureDom() {
    if ($('cmModal')) return;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var el = document.createElement('div');
    el.className = 'cm'; el.id = 'cmModal'; el.hidden = true;
    el.innerHTML = '<div class="cm-box" role="dialog" aria-modal="true" aria-label="AI 코칭 통화"><div id="cmBody"></div>' +
      '<audio id="cmAudio" autoplay playsinline></audio></div>';
    document.body.appendChild(el);
  }

  // ------------------------------------------------------------------ 화면
  function drawCall() {
    $('cmBody').innerHTML =
      '<div class="cm-call">' +
      '<div class="cm-top"><h2>' + esc(C.lead.name) + '</h2><span class="cm-state" id="cmState"><i class="dot" aria-hidden="true"></i><span id="cmStateT">연결 중…</span></span></div>' +
      '<div class="cm-meta"><div class="cm-goal">목표: 무료 진단표 문자 동의</div>' +
        '<div class="cm-ops" id="cmOps">오프닝 ·' + C.openers.map(function (o) { return '<button type="button" data-op="' + o.id + '" aria-pressed="' + (o.id === C.openerId) + '">' + o.label + '</button>'; }).join('') + '</div></div>' +
      '<div class="cm-card" id="cmCard"><div class="cm-row1"><span class="cm-pill" id="cmSrc">① 지금 읽을 말</span><span class="cm-ov" id="cmOv" hidden>말 겹침 · 먼저 듣기</span><span class="cm-speed" id="cmMs"></span></div>' +
        '<p class="cm-ans" id="cmAns">' + esc(C.greet) + '</p>' +
        '<div class="cm-qwrap" id="cmQWrap"><span class="cm-pill">② 이어서 질문</span><p class="cm-q" id="cmQ">' + esc(C.opener) + '</p></div>' +
        '<button type="button" class="cm-next" id="cmNext" hidden>다음 추천 보기</button></div>' +
      '<div class="cm-cap" id="cmCap"></div>' +
      '<div class="cm-foot">' +
      '<div class="cm-note" id="cmNote"></div>' +
      '<div class="cm-fine" id="cmFine">이어폰을 끼고, 통화 중에는 화면을 켜 두세요. 통화 내용은 코칭용으로 실시간 받아쓰기만 하고 녹음·저장하지 않아요.</div>' +
      '<label class="cm-sw" for="cmQuick">⚡ 빠른응답 <small>단골 반론은 바로 띄우기</small><input type="checkbox" role="switch" id="cmQuick"' + (C.quick ? ' checked' : '') + '></label>' +
      '<div class="cm-ctl"><button type="button" class="cm-btn" id="cmMute">🎙 음소거</button>' +
        '<button type="button" class="cm-btn hang" id="cmHang">끊기</button></div>' +
      '</div></div>';
    [].forEach.call(document.querySelectorAll('#cmOps button'), function (b) { b.onclick = function () { pickOpener(b.dataset.op); }; });
    $('cmNext').onclick = showNext;
    $('cmMute').onclick = toggleMute;
    $('cmHang').onclick = function () { hangup('내가 끊음'); };
    $('cmQuick').onchange = function () {
      C.quick = $('cmQuick').checked;
      try { localStorage.setItem('cm_quick', C.quick ? '1' : '0'); } catch (e) { /* 저장 못 해도 무관 */ }
      wsSend({ type: 'quick', on: C.quick });
    };
  }
  function setState(text, cls) {
    var el = $('cmState'), t = $('cmStateT');
    if (!el) return;
    if (t) setText('cmStateT', text); else el.textContent = text;
    var c = 'cm-state' + (cls ? ' ' + cls : '');
    if (el.className !== c) el.className = c;
  }
  function note(text) { var el = $('cmNote'); if (el) el.textContent = text || ''; }
  function setText(id, text) { var el = $(id); if (el && el.textContent !== text) el.textContent = text; }   // 같은 글자면 건드리지 않는다(깜빡임 방지)
  function sec(ms) { return (ms / 1000).toFixed(1) + '초'; }
  // 추천 카드 — 글자가 오는 대로(suggest_part) 채우고, 완성본(suggest)으로 마무리한다. 지난 추천의 조각은 버린다.
  function showSuggest(m, partial, tapped) {
    if (!$('cmAns')) return;
    var rv = Number(m.req_version != null ? m.req_version : m.seq) || 0;
    if (rv && rv < C.seq) return;                       // 지난 버전 메시지는 최신 화면을 덮지 않는다
    if (!tapped && Hold.waits(C.hold, rv)) {            // 읽는 중 — 카드는 그대로 두고 칩으로만 기다린다
      if (!C.next || rv >= C.next.rv) C.next = { rv: rv, m: m, partial: partial };
      $('cmNext').hidden = false;
      return;
    }
    C.next = null; $('cmNext').hidden = true;
    Hold.show(C.hold, rv, partial, letters(m.answer) + letters(m.question));
    if (rv) { C.seq = rv; C.ans = rv; }
    if (!C.suggested) { C.suggested = true; var ops = $('cmOps'); if (ops) ops.className = 'cm-ops fixed'; }   // 첫 추천이 뜨면 오프닝 선택은 접는다
    var ansEl = $('cmAns'); if (ansEl && ansEl.className !== 'cm-ans') ansEl.className = 'cm-ans';   // 브리지 배지 즉시 교체
    setText('cmAns', m.answer || '');
    setText('cmQ', m.question || '');
    var qw = $('cmQWrap'), noQ = !(m.question || '');
    if (qw && qw.hidden !== noQ) qw.hidden = noQ;          // 질문이 없으면 배지·구분선까지 숨긴다
    setText('cmSrc', m.end ? '정중히 마무리' : '① 지금 읽을 말');
    var t = '';
    if (m.source === 'quick') t = '⚡ 바로';
    else if (m.source === 'llm') {
      if (partial) t = m.ttft_ms ? '첫 ' + sec(m.ttft_ms) + ' …' : '';
      else t = (m.ttft_ms && m.ms && m.ttft_ms < m.ms) ? '첫 ' + sec(m.ttft_ms) + ' · 완료 ' + sec(m.ms) : (m.ms ? sec(m.ms) : '');
    }
    setText('cmMs', t);
    var cls = 'cm-card' + (m.end ? ' end' : '');
    if ($('cmCard').className !== cls) $('cmCard').className = cls;
  }
  // 기다리던 추천을 카드에 올린다 — 칩을 눌렀을 때, 또는 상대 말이 끝나 잠금이 풀렸을 때
  function showNext() {
    if (!C || !C.next) return;
    var n = C.next;
    Hold.tap(C.hold);
    showSuggest(n.m, n.partial, true);
  }
  // 자막이 올 때마다 읽기 유지 상태를 맞춘다
  function onTalk(m) {
    if (m.who === 'me') Hold.me(C.hold, m.text, !!m.final, Date.now());
    else if (Hold.them(C.hold, m.text, !!m.final, Date.now())) showNext();
  }
  // v6.1: 본 답변이 늦을 때 서버가 먼저 보내는 0.3초 리액션(bridge) — 화면에만 흐린 회색으로 먼저 띄운다(말풍선·say 아님)
  function showBridge(m) {
    if (!$('cmAns')) return;
    var rv = Number(m.req_version != null ? m.req_version : m.seq) || 0;
    if (rv && rv < C.seq) return;                       // 구버전 브리지 무시
    if (rv && C.ans >= rv) return;                      // 이미 본 답변이 온 버전이면 브리지로 덮지 않는다
    if (C.hold.full) return;                            // 완성된 문장이 떠 있으면 임시 문구로 덮지 않는다
    var t = String(m.text == null ? '' : m.text).trim();
    if (!t) return;
    if (rv) C.seq = rv;
    setText('cmAns', t);
    var el = $('cmAns'); if (el) el.className = 'cm-ans cm-bridge';
    setText('cmMs', '');                               // 지난 답변 속도는 브리지 동안 치운다
  }
  function showCaption(m) {
    var who = m.who === 'me' ? 'me' : 'them';
    if (m.final) { C.caps.push({ who: who, text: m.text }); C.live[who] = ''; if (C.caps.length > 3) C.caps.shift(); }
    else C.live[who] = m.text;
    var bubble = function (who, text, live) {
      return '<div class="cm-b ' + who + (live ? ' live' : '') + '"><small>' + (who === 'me' ? '나' : '상대') + '</small><span>' + esc(text) + '</span></div>';
    };
    var rows = C.caps.map(function (c) { return bubble(c.who, c.text, false); });
    if (C.live.them) rows.push(bubble('them', C.live.them, true));
    if ($('cmCap')) $('cmCap').innerHTML = rows.slice(-3).join('');
  }
  function tick() {
    if (!C || !C.startedAt) return;
    var s = Math.floor((Date.now() - C.startedAt) / 1000);
    setState(pad(Math.floor(s / 60)) + ':' + pad(s % 60), 'on');
  }

  // ------------------------------------------------------------------ 준비: 마이크·토큰·JsSIP
  function loadJsSIP() {
    if (root.JsSIP) return Promise.resolve();
    return new Promise(function (ok, fail) {
      var s = document.createElement('script'); s.src = JSSIP_SRC; s.onload = function () { root.JsSIP ? ok() : fail(new Error('통화 모듈을 불러오지 못했어요')); };
      s.onerror = function () { fail(new Error('통화 모듈을 불러오지 못했어요')); }; document.head.appendChild(s);
    });
  }
  function jwtPayload(token) {
    try {
      var b = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      return JSON.parse(decodeURIComponent(Array.prototype.map.call(atob(b), function (c) { return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2); }).join('')));
    } catch (e) { return null; }
  }
  function fetchToken() {
    return fetch(base() + '/copilot/sip-token', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Team-Token': C.ctx.token }, cache: 'no-store',
      body: JSON.stringify({ lead_id: C.lead.id })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw new Error(d.error || ('연결 준비 실패 (' + r.status + ')'));
        return d;
      });
    }, function () { throw new Error('코파일럿 서버에 연결하지 못했어요'); });
  }

  function open(lead, ctx) {
    if (!enabled() || C) return;
    ensureDom();
    var quick = true;
    try { quick = localStorage.getItem('cm_quick') !== '0'; } catch (e) { /* 기본값 사용 */ }
    // 업체 메모의 '첫 한 마디:' 를 바로 읽을 말로 채운다(넘겨받은 값이 없으면 메모에서 직접 읽는다)
    var custom = String(ctx.opener || '').trim();
    if (!custom && lead.note && root.TeamNote) { try { custom = root.TeamNote.parseNote(lead.note).opener || ''; } catch (e) { custom = ''; } }
    var ops = openers(lead, custom), opId = defaultOpener(ops);
    C = { lead: lead, ctx: ctx, quick: quick, openers: ops, openerId: opId, greet: greeting(lead), opener: ops.filter(function (o) { return o.id === opId; })[0].text, suggested: false, caps: [], live: { me: '', them: '' }, seq: 0, ans: 0, muted: false, ended: false, nodes: [], gate: {}, hold: null, next: null };
    C.hold = Hold.create(letters(C.greet) + letters(C.opener));
    drawCall();
    $('cmModal').hidden = false;
    // 아이폰은 '누른 순간'에만 소리 장치를 켤 수 있어서 가장 먼저 한다
    try { var AC = root.AudioContext || root.webkitAudioContext; C.actx = new AC(); if (C.actx.resume) C.actx.resume(); } catch (e) { C.actx = null; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return fail('이 브라우저는 마이크를 쓸 수 없어요. 일반 전화 버튼을 써 주세요.');
    setState('마이크 확인 중…');
    root.addEventListener('pagehide', onPageHide);
    root.addEventListener('beforeunload', onPageHide);
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false })
      .then(function (stream) {
        if (!C) { stopStream(stream); return; }
        C.local = stream;
        if (!micLive()) throw new Error(MIC_DENIED);      // 트랙이 비었거나 live 가 아니면 ua.call() 까지 가지 않는다
        setState('연결 준비 중…'); return Promise.all([fetchToken(), loadJsSIP()]);
      },
            function () { throw new Error('마이크 사용을 허용해 주세요 (브라우저 주소창 왼쪽 설정)'); })
      .then(function (res) { if (res && C && !C.ended) dial(res[0]); })
      .catch(function (e) { fail(e.message || '연결하지 못했어요'); });
    if (navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request('screen').then(function (l) { if (C) C.wake = l; else l.release(); }).catch(function () {});
  }

  // ------------------------------------------------------------------ 발신(JsSIP)
  var MIC_DENIED = '마이크 권한이 허용되지 않았어요. 다시 시도해 주세요.';
  function micLive() {
    var tracks = (C && C.local && C.local.getAudioTracks) ? C.local.getAudioTracks() : [];
    for (var i = 0; i < tracks.length; i++) { if (tracks[i].readyState === 'live') return true; }
    return false;
  }
  function dial(tok) {
    if (!micLive()) return fail(MIC_DENIED);            // 다이얼 직전 한 번 더 확인
    var p = jwtPayload(tok.token);
    if (!p || !p.ws_url || !p.sip_username || !p.realm) return fail('전화 회선 정보를 읽지 못했어요');
    var allowed = (p.allowed_caller_ids || []).map(function (n) { return String(n).replace(/[^0-9+]/g, ''); });
    var from = allowed.indexOf(tok.from_number) >= 0 ? tok.from_number : (allowed[0] || tok.from_number);
    var J = root.JsSIP;
    try {
      C.ua = new J.UA({ sockets: [new J.WebSocketInterface(p.ws_url)], uri: 'sip:' + p.sip_username + '@' + p.realm, password: p.sip_password, register: false, session_timers: false });
    } catch (e) { return fail('전화 회선에 연결하지 못했어요'); }
    beginSipStop(C.ua);
    var called = false;
    C.ua.on('connected', function () {
      if (called || !C || C.ended) return; called = true;
      if (!micLive()) { fail(MIC_DENIED); return; }      // 통화 직전 트랙 live 재확인
      setState('신호 가는 중…');
      C.rtc = C.ua.call('sip:' + tok.to + '@' + p.realm, {
        mediaStream: C.local, mediaConstraints: { audio: true, video: false }, fromUserName: from,
        pcConfig: { iceServers: tok.ice_servers || [] },
        eventHandlers: {
          progress: function () { setState('신호 가는 중…'); },
          confirmed: onAnswered,
          ended: function (e) { onRtcDone(); finish(cause(e)); },
          failed: function (e) { onRtcDone(); finish(cause(e)); }
        }
      });
      var pc = C.rtc && C.rtc.connection;
      if (pc) pc.addEventListener('track', function (ev) {
        var stream = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
        C.remote = stream; $('cmAudio').srcObject = stream;
        var pl = $('cmAudio').play(); if (pl && pl.catch) pl.catch(function () {});
        if (C.answered) startCapture();
      });
    });
    C.ua.on('disconnected', function () { if (C && !C.answered && !C.ended) fail('전화 회선 연결이 끊겼어요'); });
    C.ua.start();
  }
  function cause(e) {
    var c = String((e && e.cause) || '');
    if (/Busy/i.test(c)) return '통화 중';
    if (/No Answer|Request Timeout|Unavailable/i.test(c)) return '받지 않음';
    if (/Rejected|Not Found|Address Incomplete/i.test(c)) return '연결 안 됨';
    if (/Canceled|Terminated|BYE/i.test(c)) return C && C.answered ? '통화 종료' : '취소';
    return c || '통화 종료';
  }
  function onAnswered() {
    if (!C || C.answered) return;
    C.answered = true; C.startedAt = Date.now(); C.timer = setInterval(tick, 500); tick();
    if ($('cmFine')) $('cmFine').hidden = true;      // 연결되면 안내 문구는 접는다(알림은 cmNote 로만)
    openStream();
    startCapture();
  }

  // ------------------------------------------------------------------ 코파일럿 서버(WebSocket): 소리 보내고 자막·추천 받기
  function openStream() {
    try { C.ws = new WebSocket(base().replace(/^http/, 'ws') + '/copilot/stream'); } catch (e) { note('코칭 서버에 연결하지 못했어요. 통화는 계속됩니다.'); return; }
    C.ws.binaryType = 'arraybuffer';
    C.ws.onopen = function () { wsSend({ type: 'start', token: C.ctx.token, lead_id: C.lead.id, quick: C.quick, opener_id: C.openerId }); };
    C.ws.onmessage = function (ev) {
      if (!C) return;
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'ready') { C.wsReady = true; if (!m.stt) note('받아쓰기를 쓸 수 없어 추천이 나오지 않아요. 통화는 그대로 하세요.'); }
      else if (m.type === 'transcript') { showCaption(m); onTalk(m); }
      else if (m.type === 'overlap') { var ov = $('cmOv'); if (ov) ov.hidden = !m.on; }      // 배지만 켜고 끈다 — 카드 문장은 그대로
      else if (m.type === 'bridge') showBridge(m);
      else if (m.type === 'suggest_part') showSuggest(m, true);
      else if (m.type === 'suggest') showSuggest(m, false);
      else if (m.type === 'notice' || m.type === 'error') note(m.message);
      else if (m.type === 'summary') { C.summary = m; if (C.onSummary) C.onSummary(); }
    };
    C.ws.onclose = function () { if (C) { C.wsReady = false; if (!C.ended) note('코칭 연결이 끊겼어요. 통화는 계속됩니다.'); if (C.onSummary) C.onSummary(); } };
  }
  function wsSend(obj) { if (C && C.ws && C.ws.readyState === 1) { try { C.ws.send(JSON.stringify(obj)); } catch (e) { /* 끊김 */ } } }

  function startCapture() {
    if (!C || !C.actx || !C.local) return;
    tap(C.local, 'me', 0);
    if (C.remote) tap(C.remote, 'them', 1);   // 상대 소리가 나중에 오면 track 이벤트에서 다시 불러 준다
  }
  function tap(stream, who, ch) {
    if (C.gate[who]) return;
    var ctx = C.actx, src, proc, mute;
    try {
      src = ctx.createMediaStreamSource(stream); proc = ctx.createScriptProcessor(4096, 1, 1); mute = ctx.createGain(); mute.gain.value = 0;
      src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    } catch (e) { note('이 기기에서는 받아쓰기를 쓸 수 없어요. 통화는 계속됩니다.'); return; }
    var g = C.gate[who] = { until: 0, on: false, prev: null };
    var ratio = ctx.sampleRate / RATE;
    proc.onaudioprocess = function (ev) {
      if (!C || C.ended || !C.wsReady) return;
      var input = ev.inputBuffer.getChannelData(0), n = Math.floor(input.length / ratio), out = new Int16Array(n), sum = 0, i, j, a, b, v;
      for (i = 0; i < n; i++) {
        a = Math.floor(i * ratio); b = Math.min(input.length, Math.floor((i + 1) * ratio)); v = 0;
        for (j = a; j < b; j++) v += input[j];
        v = b > a ? v / (b - a) : 0; sum += v * v;
        out[i] = Math.max(-32768, Math.min(32767, v * 32767));
      }
      if (who === 'me' && C.muted) { g.prev = null; return; }
      var now = Date.now(), loud = Math.sqrt(sum / Math.max(1, n)) > VAD[who];
      if (loud) g.until = now + HANG_MS;
      if (now < g.until) {
        if (!g.on && g.prev) frame(ch, g.prev);     // 말머리가 잘리지 않게 직전 조각부터
        g.on = true; frame(ch, out);
      } else if (g.on) {
        g.on = false; wsSend({ type: 'pause', who: who });
      }
      g.prev = out;
    };
    C.nodes.push(src, proc, mute);
  }
  function frame(ch, pcm) {
    if (!C || !C.ws || C.ws.readyState !== 1) return;
    var buf = new Uint8Array(1 + pcm.byteLength); buf[0] = ch; buf.set(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), 1);
    try { C.ws.send(buf.buffer); } catch (e) { /* 끊김 */ }
  }

  function toggleMute() {
    if (!C || !C.local) return;
    C.muted = !C.muted;
    C.local.getAudioTracks().forEach(function (t) { t.enabled = !C.muted; });
    $('cmMute').textContent = C.muted ? '🔇 음소거 중' : '🎙 음소거';
    $('cmMute').className = 'cm-btn' + (C.muted ? ' on' : '');
  }

  // ------------------------------------------------------------------ 끝내기 → 요약 초안
  // SIP 소켓(ua.stop)은 BYE/CANCEL 이 실제로 나갈 시간을 주고 닫는다: terminate 후 900ms(최대 1200ms), ended/failed 가 먼저 오면 250ms 뒤.
  function beginSipStop(ua) {
    if (SIP_STOP.timer) clearTimeout(SIP_STOP.timer);
    SIP_STOP = { timer: null, at: 0, ua: ua, done: false, after: [] };
  }
  function armSipStop(at) {
    if (SIP_STOP.done || !SIP_STOP.ua) return;
    if (SIP_STOP.at && SIP_STOP.at <= at) return;        // 이미 더 이른 예약이 있으면 그대로
    SIP_STOP.at = at;
    if (SIP_STOP.timer) clearTimeout(SIP_STOP.timer);
    SIP_STOP.timer = setTimeout(flushSipStop, Math.max(0, at - Date.now()));
  }
  function flushSipStop() {
    if (SIP_STOP.done) return;
    SIP_STOP.done = true;
    if (SIP_STOP.timer) { clearTimeout(SIP_STOP.timer); SIP_STOP.timer = null; }
    try { if (SIP_STOP.ua) SIP_STOP.ua.stop(); } catch (e) { /* 무시 */ }
    var cbs = SIP_STOP.after; SIP_STOP.after = [];
    cbs.forEach(function (f) { try { f(); } catch (e) { /* 무시 */ } });
  }
  function afterSipStop(fn) { if (SIP_STOP.done) fn(); else SIP_STOP.after.push(fn); }
  function closePc() {
    var pc = C && C.rtc && C.rtc.connection;
    if (pc && pc.signalingState !== 'closed') { try { pc.close(); } catch (e) { /* 무시 */ } }   // 오디오 스트림 즉시 차단
  }
  function onRtcDone() {
    closePc();
    if (!SIP_STOP.done && SIP_STOP.ua) armSipStop(Date.now() + 250);   // BYE 교환 끝 → 250ms 뒤 SIP 소켓 닫기
  }
  function onPageHide() { if (C && !C.ended && C.rtc) hangup('화면 닫음'); }
  function hangup(why) {
    if (!C || C.ended) return;
    var rtc = C.rtc;
    if (rtc && !rtc.isEnded()) {
      C.byeAt = Date.now();
      try { rtc.terminate(); C.byeSent = true; }
      catch (e) { C.byeError = String((e && e.message) || e); try { if (root.console) root.console.warn('[callmate] BYE failed', e); } catch (e2) { /* 무시 */ } }
      closePc();
      if (C.local) stopStream(C.local);
      armSipStop(C.byeAt + 900);          // BYE/CANCEL 이 나갈 시간을 주고 SIP 소켓을 닫는다(최대 1200ms 안)
    } else {
      flushSipStop();                     // 보낼 BYE 가 없으면 바로 닫는다
    }
    finish(why);
  }
  function stopStream(s) { try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* 무시 */ } }
  function release() {
    if (!C) return;
    if (C.timer) clearInterval(C.timer);
    C.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) { /* 무시 */ } });
    C.nodes = [];
    if (C.local) stopStream(C.local);
    C.local = null;
    try { if (C.actx && C.actx.close) C.actx.close(); } catch (e) { /* 무시 */ }
    C.actx = null;
    try { if (C.wake) C.wake.release(); } catch (e) { /* 무시 */ }
    C.wake = null;
    var au = $('cmAudio'); if (au) au.srcObject = null;
    root.removeEventListener('pagehide', onPageHide);
    root.removeEventListener('beforeunload', onPageHide);
    if (!SIP_STOP.done && !C.byeAt) flushSipStop();   // 거는 중 실패·상대 종료처럼 보낼 BYE 가 없을 때만 즉시 닫는다
  }
  function fail(message) {
    if (!C) return;
    C.ended = true; release();
    setState('연결 실패', 'bad');
    $('cmBody').innerHTML = '<div class="cm-top"><h2>' + esc(C.lead.name) + '</h2><span class="cm-state bad">연결 실패</span></div>' +
      '<div class="cm-note" style="margin:10px 0">' + esc(message) + '</div>' +
      '<div class="cm-fine" style="margin-bottom:10px">일반 📞 전화 걸기 버튼은 그대로 쓸 수 있어요.</div>' +
      '<button type="button" class="cm-btn" id="cmClose" style="width:100%">닫기</button>';
    $('cmClose').onclick = close;
  }
  function finish(why) {
    if (!C || C.ended) return;
    C.ended = true;
    var secs = C.startedAt ? Math.round((Date.now() - C.startedAt) / 1000) : 0, answered = !!C.answered;
    if (C.timer) clearInterval(C.timer);
    setState(answered ? '정리 중…' : why, answered ? '' : 'bad');
    if ($('cmHang')) $('cmHang').disabled = true;
    var done = false;
    var show = function () {
      if (done || !C) return; done = true;
      var s = C.summary || (answered
        ? { result: '재통화', lines: ['(자동 요약을 받지 못했어요)', '통화 내용을 직접 적어 주세요', ''], next_contact: '', ai: false }
        : { result: '부재', lines: [why + ' — 연결되지 않았어요', '', ''], next_contact: '', ai: false });
      try { if (C.ws) C.ws.close(); } catch (e) { /* 무시 */ }
      afterSipStop(release);        // BYE/CANCEL 이 SIP 소켓으로 나갈 시간을 주고 정리한다(0ms 릴리스 레이스 제거)
      drawSummary(s, secs, why);
    };
    if (answered && C.ws && C.ws.readyState === 1) { C.onSummary = show; wsSend({ type: 'stop' }); setTimeout(show, 9000); }
    else show();
  }
  function drawSummary(s, secs, why) {
    var results = ['관심', '재통화', '거절', '부재'], picked = results.indexOf(s.result) >= 0 ? s.result : '재통화';
    var text = (s.lines || []).filter(Boolean).map(function (l) { return '· ' + l; }).join('\n');
    $('cmBody').innerHTML = '<div class="cm-sum">' +
      '<div class="cm-top" style="margin-bottom:10px"><h2>' + esc(C.lead.name) + '</h2><span class="cm-state">' + (secs ? '통화 ' + pad(Math.floor(secs / 60)) + ':' + pad(secs % 60) : esc(why)) + '</span></div>' +
      '<h3>통화 정리 ' + (s.ai ? '(AI 초안 — 고쳐서 저장하세요)' : '') + '</h3>' +
      '<div class="cm-res" id="cmRes">' + results.map(function (r) { return '<button type="button" data-r="' + r + '" aria-pressed="' + (r === picked) + '">' + r + '</button>'; }).join('') + '</div>' +
      '<textarea id="cmText" aria-label="통화 요약">' + esc(text) + '</textarea>' +
      '<label for="cmNext">다음 연락일 (선택)</label><input id="cmNext" type="date" value="' + esc(s.next_contact || '') + '">' +
      '<div class="cm-row"><button type="button" class="cm-btn" id="cmClose">저장 안 함</button><button type="button" class="cm-btn gold" id="cmSave">CRM 이력에 저장</button></div>' +
      '<div class="cm-fine" style="margin-top:8px">저장을 눌러야만 이력에 남아요. 받아쓴 원문은 저장되지 않아요.</div></div>';
    [].forEach.call($('cmRes').querySelectorAll('button'), function (b) {
      b.onclick = function () { picked = b.dataset.r; [].forEach.call($('cmRes').querySelectorAll('button'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); };
    });
    $('cmClose').onclick = close;
    $('cmSave').onclick = function () {
      var body = $('cmText').value.trim();
      if (!body) { C.ctx.toast('요약을 한 줄이라도 적어 주세요', true); return; }
      $('cmSave').disabled = true;
      var log = { action_type: '전화', content: '[AI 코칭 통화 · ' + picked + ']\n' + body, reject_reason: picked === '거절' ? body.split('\n')[0].replace(/^·\s*/, '') : '', next_action_at: picked === '거절' ? '' : ($('cmNext').value || '') };
      Promise.resolve(C.ctx.saveLog(log)).then(function () { C.ctx.toast('이력에 저장했어요'); close(); },
        function (e) { $('cmSave').disabled = false; C.ctx.toast((e && e.message) || '저장하지 못했어요', true); });
    };
  }
  function close() {
    if (!C) return;
    if (!C.ended) { hangup('내가 끊음'); return; }
    flushSipStop();                 // BYE 대기 중이어도 사용자가 닫으면 바로 정리(release 콜백 포함)
    root.removeEventListener('pagehide', onPageHide);
    root.removeEventListener('beforeunload', onPageHide);
    $('cmModal').hidden = true; $('cmBody').innerHTML = '';
    var ctx = C.ctx; C = null;
    if (ctx.onClose) ctx.onClose();
  }

  // ------------------------------------------------------------------ 💬 채팅 테스트(모의 상담) — 전화·Deepgram 없이 서버 /copilot/sim 으로 같은 흐름을 글로 돌린다
  var SIM = null;                // 진행 중인 채팅 테스트 1건
  var SIM_CHIPS = ['여보세요?', '네, 말씀하세요', '어떻게 나와요?', '뭐 하는 곳인데요?', '인스타로 다 오는데요', '얼마예요?'];
  function simIsGreet(t) {          // 상대가 받으며 하는 첫 인사 — '여보세요?'·'네, 말씀하세요' 같은 말에만 [나] 업종별 오프닝이 나간다
    var n = String(t || '').replace(/[\s?.,!~]+/g, '');
    return /^(?:여보세요|여보셔요|여보세여|여보새요|안녕하세요|안녕하세여|안녕하십니까|네|예|넵|네네|예예)(?:말씀하세요|말씀하세여)?$/.test(n);
  }
  var SIM_HINT = "상대가 '여보세요?'라고 먼저 말하도록 입력해 보세요.";
  var SIM_STAGE = { S0: '연결', S1: '이유', S2: '확인', S3: '제안', S4: '확정', END: '마무리' };
  var SIM_CSS = '' +
    '.cs{position:fixed;inset:0;z-index:85;background:rgba(24,32,51,.55);display:flex;align-items:flex-end;justify-content:center}' +
    '.cs[hidden]{display:none}' +
    '.cs-box{width:100%;max-width:640px;height:min(96dvh,880px);overflow:hidden;background:#FFFCF8;border-radius:18px 18px 0 0;padding:12px 14px calc(12px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:8px}' +
    '@media(min-width:760px){.cs{align-items:center}.cs-box{border-radius:18px;height:min(90dvh,860px)}}' +
    '.cs *{min-width:0}' +
    '.cs-top{display:flex;align-items:center;gap:6px;min-width:0}' +
    '.cs-top h2{flex:1;min-width:0;font-size:16.5px;color:#1E305E;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.cs-meta{display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap}' +
    '.cs-meta .cs-mini{margin-left:auto}' +
    '.cs-badge{flex:none;font-size:12px;font-weight:800;color:#fff;background:#1E305E;border-radius:999px;padding:4px 10px;white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '.cs-fix{flex:none;font-size:12px;font-weight:800;color:#8a6a1f;background:#fbf0cf;border-radius:999px;padding:4px 10px;white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '.cs-mini{flex:none;min-height:30px;padding:2px 10px;border-radius:999px;border:1px solid #e7e2d8;background:#fff;font-size:12px;font-weight:700;color:#5B6476}' +
    '.cs-auto{flex:none;display:inline-flex;align-items:center;gap:4px;min-height:30px;padding:2px 9px;border-radius:999px;border:1px solid #e7e2d8;background:#fff;font-size:12px;font-weight:800;color:#5B6476;white-space:nowrap;cursor:pointer;user-select:none}' +
    '.cs-auto input{width:14px;height:14px;margin:0;accent-color:#1E305E;cursor:pointer}' +
    '.cs-auto.on{background:#EAEFF7;border-color:#CBD7EC;color:#1E305E}' +
    '.cs-audit{flex:none;font-size:11.5px;color:#5B6476;background:#f5f1e9;border-radius:9px;padding:5px 9px;line-height:1.45;overflow-wrap:anywhere}' +
    '.cs-audit:empty{display:none}' +
    '.cs-card{flex:none;background:#1E305E;color:#fff;border-radius:16px;padding:12px 14px 14px;min-width:0}' +
    '.cs-card.end{background:#7c2f29}' +
    '.cs-row1{display:flex;align-items:center;gap:6px;margin-bottom:6px}' +
    '.cs-pill{display:inline-flex;font-size:11.5px;font-weight:800;color:#3a2c08;background:#d9b962;border-radius:999px;padding:2px 9px;white-space:nowrap}' +
    '.cs-speed{margin-left:auto;font-size:11.5px;font-weight:700;color:#dfe5f3;background:rgba(255,255,255,.14);border-radius:999px;padding:2px 9px;white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '.cs-speed:empty{display:none}' +
    '.cs-ans{font-size:19px;line-height:1.42;font-weight:800;color:#fff;overflow-wrap:anywhere;margin:0}' +
    '.cs-ans.cm-bridge{opacity:.72;color:#c6cde0;font-weight:700}' +
    '.cs-qwrap{margin-top:9px;padding-top:8px;border-top:1px solid rgba(255,255,255,.18)}' +
    '.cs-qwrap[hidden]{display:none}' +
    '.cs-q{font-size:15.5px;line-height:1.45;font-weight:700;color:#f3e6c6;overflow-wrap:anywhere;margin:4px 0 0}' +
    '.cs-q-empty{font-size:12.5px;line-height:1.4;font-weight:600;color:#9aa6bf;margin:4px 0 0}' +
    '.cs-q-empty[hidden]{display:none}' +
    '.cs-log{flex:1 1 auto;min-height:70px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding:2px 0;overscroll-behavior:contain}' +
    '.cs-log:empty::before{content:"상대 말을 보내면 여기에 [나]·[상대] 대화가 쌓여요.";color:#9aa0ad;font-size:12.5px;padding:4px 2px}' +
    '.cs-b{max-width:88%;display:flex;flex-direction:column;align-items:flex-start}' +
    '.cs-b.me{align-self:flex-end;align-items:flex-end}' +
    '.cs-b small{font-size:10.5px;font-weight:700;color:#9aa0ad;margin:0 6px 1px}' +
    '.cs-b span{font-size:13.5px;line-height:1.45;color:#182033;background:#F1F2F4;border-radius:13px 13px 13px 4px;padding:6px 10px;overflow-wrap:anywhere}' +
    '.cs-b.me span{background:#EAEFF7;border-radius:13px 13px 4px 13px}' +
    '.cs-chips{flex:none;display:flex;flex-wrap:wrap;gap:5px}' +
    '.cs-chips button{font-size:12px;font-weight:700;color:#1E305E;background:#fff;border:1px solid #d6d3ca;border-radius:999px;padding:5px 10px;line-height:1.3}' +
    '.cs-form{flex:none;display:flex;align-items:center;gap:6px}' +
    '.cs-who{flex:none;display:flex;border:1px solid #e7e2d8;border-radius:10px;overflow:hidden;background:#fff}' +
    '.cs-who button{padding:8px 9px;font-size:12.5px;font-weight:800;color:#5B6476;background:#fff}' +
    '.cs-who button[aria-pressed="true"]{background:#1E305E;color:#fff}' +
    '.cs-who button:disabled{opacity:.4;cursor:default}' +
    '.cs-form input{flex:1;min-width:0;height:40px;border:1px solid #e7e2d8;border-radius:10px;background:#fff;padding:8px 10px;font-size:15px}' +
    '.cs-send{flex:none;height:40px;padding:0 12px;border-radius:10px;background:#B08C42;color:#fff;font-size:14px;font-weight:800}' +
    '.cs-note{flex:none;font-size:11.5px;line-height:1.4;color:#8a6a1f;background:#fbf3e2;border-radius:9px;padding:5px 9px;overflow-wrap:anywhere}' +
    '.cs-note:empty{display:none}' +
    '@media(max-width:400px){.cs-ans{font-size:17.5px}.cs-chips button{font-size:11.5px;padding:5px 8px}.cs-who button{padding:8px 7px}.cs-form input{font-size:14px}.cs-mini{padding:2px 8px}.cs-auto{padding:2px 7px}}';

  function simEnsureDom() {
    if (!$('csStyle')) { var st = document.createElement('style'); st.id = 'csStyle'; st.textContent = SIM_CSS; document.head.appendChild(st); }
    if ($('csModal')) return;
    var el = document.createElement('div');
    el.className = 'cs'; el.id = 'csModal'; el.hidden = true;
    el.innerHTML =
      '<div class="cs-box" role="dialog" aria-modal="true" aria-label="콜메이트 채팅 테스트">' +
        '<div class="cs-top"><h2 id="csName">업체</h2><button type="button" class="cs-mini" id="csClose">닫기</button></div>' +
        '<div class="cs-meta"><span class="cs-badge" id="csStage">S0 · 연결</span><span class="cs-fix" id="csFix">교체=0</span>' +
          '<label class="cs-auto on" id="csAutoWrap" for="csAutoMe"><input type="checkbox" id="csAutoMe" checked>자동 [나]</label>' +
          '<button type="button" class="cs-mini" id="csReset">초기화</button></div>' +
        '<div class="cs-audit" id="csAudit"></div>' +
        '<div class="cs-card" id="csCard">' +
          '<div class="cs-row1"><span class="cs-pill" id="csPill">① 지금 읽을 말</span><span class="cs-speed" id="csSpeed"></span></div>' +
          '<p class="cs-ans" id="csAns">아래에서 상대 말을 보내면 추천이 여기에 나와요.</p>' +
          '<div class="cs-qwrap" id="csQWrap" hidden><span class="cs-pill">② 이어서 질문</span><p class="cs-q" id="csQ"></p><p class="cs-q-empty" id="csQEmpty" hidden>(여백 — 상대 말 기다리기)</p></div>' +
        '</div>' +
        '<div class="cs-log" id="csLog" aria-live="polite"></div>' +
        '<div class="cs-chips" id="csChips"></div>' +
        '<div class="cs-form">' +
          '<div class="cs-who" role="group" aria-label="말하는 쪽"><button type="button" data-who="them" aria-pressed="true">상대</button><button type="button" data-who="me" aria-pressed="false">나</button></div>' +
          '<input id="csInput" type="text" autocomplete="off" placeholder="상대 말 입력…" aria-label="대화 입력">' +
          '<button type="button" class="cs-send" id="csSend">전송</button>' +
        '</div>' +
        '<div class="cs-note" id="csNote"></div>' +
      '</div>';
    document.body.appendChild(el);
  }
  function simNote(t) { setText('csNote', t || ''); }
  function simSetStage(stage) {
    if (SIM) SIM.stage = stage || 'S0';
    var s = stage || 'S0';
    setText('csStage', s + (SIM_STAGE[s] ? ' · ' + SIM_STAGE[s] : ''));
  }
  function simSetFix(n) { if (SIM) SIM.fixes = Number(n) || 0; setText('csFix', '교체=' + (Number(n) || 0)); }
  function simSetSpeed(t) { setText('csSpeed', t || ''); }
  function simSetWho(who) {
    if (!SIM) return;
    if (SIM.autoMe) who = 'them';            // 자동 [나]가 ON이면 입력은 항상 상대 말
    SIM.who = who === 'me' ? 'me' : 'them';
    [].forEach.call(document.querySelectorAll('#csModal .cs-who button'), function (b) { b.setAttribute('aria-pressed', b.dataset.who === SIM.who ? 'true' : 'false'); });
    var inp = $('csInput'); if (inp) inp.placeholder = SIM.who === 'me' ? '나(내가 할 말) 입력…' : '상대 말 입력…';
  }
  function simSetAutoMe(on) {
    if (!SIM) return;
    SIM.autoMe = !!on;
    try { localStorage.setItem('cs_autome', SIM.autoMe ? '1' : '0'); } catch (e) { /* 저장 못 해도 무관 */ }
    var cb = $('csAutoMe'); if (cb && cb.checked !== SIM.autoMe) cb.checked = SIM.autoMe;
    var wrap = $('csAutoWrap'); if (wrap) wrap.className = 'cs-auto' + (SIM.autoMe ? ' on' : '');
    [].forEach.call(document.querySelectorAll('#csModal .cs-who button'), function (b) { b.disabled = SIM.autoMe; });
    simSetWho(SIM.autoMe ? 'them' : SIM.who);
  }
  function simAppend(who, text) {
    var log = $('csLog'); if (!log) return;
    var b = document.createElement('div');
    b.className = 'cs-b ' + (who === 'me' ? 'me' : 'them');
    var small = document.createElement('small'); small.textContent = who === 'me' ? '나' : '상대';
    var span = document.createElement('span'); span.textContent = text || '';
    b.appendChild(small); b.appendChild(span); log.appendChild(b);
    log.scrollTop = log.scrollHeight;
  }
  function simShowSuggest(m, partial) {
    if (!$('csAns') || !SIM) return;
    var rv = Number(m.req_version != null ? m.req_version : m.seq) || 0;
    if (rv && rv < SIM.seq) return;                     // 지난 버전 메시지는 최신 화면을 덮지 않는다
    if (rv) { SIM.seq = rv; SIM.ans = rv; }
    var ansEl = $('csAns'); if (ansEl && ansEl.className !== 'cs-ans') ansEl.className = 'cs-ans';   // 브리지 배지 즉시 교체
    setText('csAns', m.answer || '');
    if (!partial) {
      var pt = String(m.answer || '').replace(/\s+/g, ' ').trim(), pq = String(m.question || '').replace(/\s+/g, ' ').trim();
      setText('csQ', pq);
      $('csQWrap').hidden = false;
      $('csQ').hidden = !pq;
      $('csQEmpty').hidden = !!pq;           // v4.3: 질문이 빈 문자열이면 억지 문구 없이 작은 회색 안내만
      if (m.stage) simSetStage(m.stage);
      setText('csPill', m.end ? '정중히 마무리' : '① 지금 읽을 말');
      $('csCard').className = 'cs-card' + (m.end ? ' end' : '');
      // v4.3: 완성된 추천은 그 즉시 [나] 말풍선 + 서버 say 로 내려보낸다(중복 방지 큐 SIM.opt 가 echo 를 거른다)
      SIM.pending = null;
      if (SIM.autoMe && pt) {
        simSayMe((pt + ' ' + pq).trim());
        if (m.end) simNote('마무리 인사를 [나]로 보냈어요. 계속하려면 초기화를 눌러 주세요.');
      }
    }
    if (typeof m.fixes === 'number') simSetFix(m.fixes);
    if (partial) simSetSpeed(m.source === 'quick' ? '0ms quick' : ((m.ttft_ms || m.ms || 0) + 'ms llm …'));
    else simSetSpeed((Number(m.ms) || 0) + 'ms ' + (m.source || ''));
  }
  // v6.1: 채팅 테스트에서도 bridge 를 ① 칸에 흐린 회색으로 먼저 표시 — [나] 말풍선·say 에는 절대 넣지 않는다
  function simShowBridge(m) {
    if (!$('csAns') || !SIM) return;
    var rv = Number(m.req_version != null ? m.req_version : m.seq) || 0;
    if (rv && rv < SIM.seq) return;
    if (rv && SIM.ans >= rv) return;
    var t = String(m.text == null ? '' : m.text).trim();
    if (!t) return;
    if (rv) SIM.seq = rv;
    setText('csAns', t);
    var el = $('csAns'); if (el) el.className = 'cs-ans cm-bridge';
    simSetSpeed('');
  }
  function simSayMe(text) {   // 자동 [나] — 말풍선을 먼저 그리고 say 전송(서버가 되돌려 주는 transcript echo 는 simOnMessage 가 걸러 낸다)
    if (!SIM) return false;
    var t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!t) return false;
    SIM.opt.push(t);
    simAppend('me', t);
    simWsSend({ type: 'say', who: 'me', text: t });
    return true;
  }
  function simSendSay(who, text) {
    if (!SIM) return false;
    var t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!t) return false;
    if (!SIM.ready) { simNote('연결을 기다리는 중이에요…'); return false; }
    if (who === 'me') {                          // 수동 [나] — 직접 쓴 말
      SIM.pending = null;
      simWsSend({ type: 'say', who: 'me', text: t });
      return true;
    }
    // 실제 전화처럼 — 상대가 첫 '여보세요?' 하고 받은 직후에 [나] 업종별 오프닝이 나간다(먼저 나가 있지 않는다)
    if (SIM.greetPending) {
      SIM.greetPending = false;
      if (SIM.autoMe && SIM.greet && simIsGreet(t)) {
        SIM.optThem.push(t);                 // 상대 말풍선을 먼저 그리고 say 전송 — 서버가 되돌려 주는 transcript echo 는 simOnMessage 가 거른다
        simAppend('them', t);
        simWsSend({ type: 'say', who: 'them', text: t });
        simSayMe(SIM.greet);
        simNote('');
        return true;
      }
      simNote('');
    }
    // v4.3: 완성된 추천은 도착 즉시 자동 [나]로 이미 보냈으므로, 상대 말만 그대로 보낸다(중복 없음)
    simWsSend({ type: 'say', who: 'them', text: t });
    return true;
  }
  function simWsSend(obj) { if (SIM && SIM.ws && SIM.ws.readyState === 1) { try { SIM.ws.send(JSON.stringify(obj)); } catch (e) { /* 끊김 */ } } }
  function simOnMessage(m) {
    if (!SIM) return;
    if (m.type === 'ready') {
      SIM.ready = true; SIM.seq = 0;
      if (m.lead_name) setText('csName', m.lead_name);
      simSetStage(m.stage || 'S0'); simSetFix(typeof m.fixes === 'number' ? m.fixes : 0);
      setText('csAudit', m.audit_summary ? 'AI 진단: ' + m.audit_summary : '');
      simNote(SIM.greetPending ? SIM_HINT : '');             // 빈 대화창으로 시작 — 상대가 '여보세요?' 하면 그때 [나] 오프닝
    } else if (m.type === 'transcript') {
      var et = String(m.text == null ? '' : m.text).replace(/\s+/g, ' ').trim();
      if (m.who === 'me' && m.final && SIM.opt.length && SIM.opt[0] === et) SIM.opt.shift();   // 이미 그린 자동 [나] 말풍선의 echo
      else if (m.who === 'them' && m.final && SIM.optThem.length && SIM.optThem[0] === et) SIM.optThem.shift();   // 이미 그린 첫 '여보세요?' 말풍선의 echo
      else simAppend(m.who, m.text);
    } else if (m.type === 'bridge') {
      simShowBridge(m);
    } else if (m.type === 'suggest_part') {
      simShowSuggest(m, true);
    } else if (m.type === 'suggest') {
      simShowSuggest(m, false);
    } else if (m.type === 'notice' || m.type === 'error') {
      simNote(m.message || '문제가 생겼어요');
    }
  }
  function simConnect() {
    if (!SIM) return;
    try { SIM.ws = new WebSocket(base().replace(/^http/, 'ws') + '/copilot/sim'); }
    catch (e) { simNote('테스트 서버에 연결하지 못했어요'); return; }
    SIM.ws.onopen = function () { simWsSend({ type: 'start', mode: 'sim', token: SIM.ctx.token || '', lead_id: SIM.lead.id }); };
    SIM.ws.onmessage = function (ev) { if (!SIM) return; var m; try { m = JSON.parse(ev.data); } catch (e) { return; } simOnMessage(m); };
    SIM.ws.onclose = function () { if (SIM && !SIM.ended) { SIM.ready = false; simNote('테스트 연결이 끊겼어요. 닫았다가 다시 열어 주세요.'); } };
  }
  function simReset() {
    if (!SIM) return;
    SIM.ready = false; SIM.seq = 0; SIM.ans = 0; SIM.pending = null; SIM.opt = []; SIM.optThem = []; SIM.greetPending = true;
    $('csLog').innerHTML = '';
    var csAnsEl = $('csAns'); if (csAnsEl) csAnsEl.className = 'cs-ans';
    setText('csAns', '초기화했어요. 상대 말을 보내 주세요.'); setText('csQ', ''); $('csQWrap').hidden = true; $('csQ').hidden = false; $('csQEmpty').hidden = true;
    setText('csSpeed', ''); setText('csPill', '① 지금 읽을 말'); $('csCard').className = 'cs-card';
    simSetStage('S0'); simSetFix(0); simSetWho('them'); simNote('초기화 중…');
    simWsSend({ type: 'reset' });
  }
  function onSimPageHide() { if (SIM) simClose(); }
  function simClose() {
    if (!SIM) return;
    SIM.ended = true;
    simWsSend({ type: 'stop' });
    try { if (SIM.ws) SIM.ws.close(); } catch (e) { /* 무시 */ }
    root.removeEventListener('pagehide', onSimPageHide);
    $('csModal').hidden = true;
    var ctx = SIM.ctx; SIM = null;
    if (ctx && ctx.onClose) ctx.onClose();
  }
  function openSim(lead, ctx) {
    if (!enabled() || SIM) return;
    simEnsureDom();
    var autoMe = true;                     // 자동 [나] — 기본 ON
    try { autoMe = localStorage.getItem('cs_autome') !== '0'; } catch (e) { /* 기본값 사용 */ }
    SIM = { lead: lead, ctx: ctx || {}, ws: null, ready: false, stage: 'S0', fixes: 0, seq: 0, ans: 0, who: 'them', ended: false,
            autoMe: autoMe, pending: null, opt: [], optThem: [], greet: greeting(lead), greetPending: true };
    setText('csName', lead.name || '업체');
    setText('csStage', 'S0 · 연결'); setText('csFix', '교체=0'); setText('csAudit', '');
    var csAnsInit = $('csAns'); if (csAnsInit) csAnsInit.className = 'cs-ans';
    setText('csAns', '아래에서 상대 말을 보내면 추천이 여기에 나와요.');
    setText('csQ', ''); setText('csSpeed', ''); setText('csPill', '① 지금 읽을 말'); setText('csNote', '연결 중…');
    $('csQWrap').hidden = true; $('csQ').hidden = false; $('csQEmpty').hidden = true; $('csLog').innerHTML = ''; $('csInput').value = ''; $('csCard').className = 'cs-card';
    $('csChips').innerHTML = SIM_CHIPS.map(function (t) { return '<button type="button">' + esc(t) + '</button>'; }).join('');
    [].forEach.call($('csChips').querySelectorAll('button'), function (b) { b.onclick = function () { simSendSay('them', b.textContent); }; });
    [].forEach.call(document.querySelectorAll('#csModal .cs-who button'), function (b) { b.onclick = function () { simSetWho(b.dataset.who); }; });
    $('csAutoMe').onchange = function () { simSetAutoMe($('csAutoMe').checked); };
    simSetAutoMe(autoMe);
    simSetWho('them');
    $('csSend').onclick = function () { if (simSendSay(SIM ? SIM.who : 'them', $('csInput').value)) $('csInput').value = ''; };
    $('csInput').onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('csSend').onclick(); } };
    $('csReset').onclick = simReset;
    $('csClose').onclick = simClose;
    $('csModal').hidden = false;
    root.addEventListener('pagehide', onSimPageHide);
    simConnect();
  }

  root.Callmate = { enabled: enabled, open: open, openSim: openSim, busy: function () { return !!C || !!SIM; }, _hold: Hold };
})(window);
