// 독립 페이지 분리(2026-12-31) 구조 확인 — `node --test tests/*.test.js`
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const SLUGS = ['why', 'examples', 'pricing', 'sample', 'faq', 'inquiry'];
const ld = (html) => JSON.parse(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/.exec(html)[1])['@graph'];

test('6개 독립 페이지: 고유 제목·설명·canonical·OG·구조화 데이터·h1 하나', () => {
  const titles = new Set(), descs = new Set();
  for (const s of SLUGS) {
    const h = read(`${s}/index.html`);
    const title = /<title>(.*?)<\/title>/.exec(h)[1], desc = /<meta name="description" content="(.*?)">/.exec(h)[1];
    titles.add(title); descs.add(desc);
    assert.ok(h.includes(`<link rel="canonical" href="https://aeomate.kr/${s}">`), s);
    assert.ok(h.includes(`<meta property="og:url" content="https://aeomate.kr/${s}">`), s);
    assert.equal((h.match(/<h1[ >]/g) || []).length, 1, s + ' h1');
    assert.ok(ld(h).some((x) => x['@type'] === 'BreadcrumbList'), s);
    assert.ok(h.includes('/assets/site.20270102d.css') && h.includes('/assets/site.20270102b.js'), s);
    // 2026-12-31: 상단 메뉴의 중복 '무료 진단' 링크를 '결제'(/checkout)로 바꿔 /inquiry 메뉴에는 현재 표시가 없다(본문 breadcrumb에 유지)
    if (s === 'inquiry') assert.ok(h.includes('<li aria-current="page">무료 진단</li>'), s + ' 현재 위치');
    else assert.ok(h.includes(`<a href="/${s}" aria-current="page">`), s + ' 현재 메뉴');
  }
  assert.equal(titles.size, 6);
  assert.equal(descs.size, 6);
});

test('메뉴·푸터·본문에 옛 앵커 링크가 남아 있지 않다', () => {
  for (const f of ['index.html', ...SLUGS.map((s) => `${s}/index.html`), 'checkout/index.html', 'pay/index.html', 'pay/success/index.html', 'pay/fail/index.html']) {
    const h = read(f);
    for (const s of SLUGS) {
      assert.ok(!h.includes(`href="#${s}"`), `${f} #${s}`);
      assert.ok(!h.includes(`href="/#${s}"`), `${f} /#${s}`);
    }
    for (const s of SLUGS) assert.ok(h.includes(`href="/${s}"`), `${f} → /${s}`);
  }
  for (const f of ['aeo-daejeon/index.html', 'guide/aeo-agency/index.html']) assert.ok(!read(f).includes('href="/#'), f);
});

test('홈: 옛 주소 호환, 각 페이지 카드, 대전 페이지 내부 링크', () => {
  const h = read('index.html');
  assert.ok(h.includes("location.replace(m[h])"));
  assert.ok((h.match(/href="\/aeo-daejeon"/g) || []).length >= 2);
  assert.equal((h.match(/<h1[ >]/g) || []).length, 1);
  assert.ok(ld(h).some((x) => x['@type'] === 'ProfessionalService'));
  assert.ok(!ld(h).some((x) => x['@type'] === 'FAQPage'), 'FAQPage 는 /faq 한 곳에만');
  assert.ok(!JSON.stringify(ld(h)).includes('aeomate.kr/#plan-'));
});

test('/faq: 17문항 이상을 제목으로 펼치고 FAQPage 와 본문이 같다', () => {
  const h = read('faq/index.html');
  const qs = [...h.matchAll(/<article class="qa" id="q\d+">\s*<h2>(.*?)<\/h2>/g)].map((m) => m[1]);
  assert.ok(qs.length >= 17, String(qs.length));
  assert.ok(!h.includes('<details'));
  const page = ld(h).find((x) => x['@type'] === 'FAQPage');
  assert.deepEqual(page.mainEntity.map((q) => q.name), qs);
  const pay = page.mainEntity.find((q) => q.name === '결제는 어떻게 하나요?').acceptedAnswer.text;
  assert.ok(pay.includes('297,000원') && pay.includes('개별 결제 링크'));
});

test('/pricing: Service·Offer 구조화 데이터와 결제 페이지 분리', () => {
  const h = read('pricing/index.html');
  const svc = ld(h).find((x) => x['@type'] === 'Service');
  assert.deepEqual(svc.offers.map((o) => o.price), ['297000', '462000', '869000']);
  assert.ok(h.includes('href="/checkout?plan=light"') && h.includes('href="/checkout?plan=standard"') && h.includes('href="/checkout?plan=premium"'));
  assert.ok(!h.includes('id="payForm"'));
  assert.ok(!h.includes('https://js.tosspayments.com/v2/standard'));
  assert.ok(h.includes("if (location.hash === '#checkout') location.replace('/checkout');"));
});

test('/checkout: 독립 결제 페이지 (3요금제 선택기·토스 결제 폼·구조화 데이터·현재 메뉴)', () => {
  const c = read('checkout/index.html');
  assert.ok(c.includes('<title>결제 — 라이트·스탠다드·프리미엄 첫 달 바로 결제 | 에오메이트</title>'));
  assert.ok(c.includes('<link rel="canonical" href="https://aeomate.kr/checkout">'));
  assert.ok(c.includes('<meta name="robots" content="index,follow'));
  assert.ok(c.includes('<a href="/checkout" aria-current="page">결제</a>'));
  assert.ok(c.includes('<li><a href="/">홈</a></li><li aria-current="page">결제</li>'));
  assert.ok(c.includes('https://js.tosspayments.com/v2/standard'));
  assert.ok(c.includes('id="payForm"'));
  // 요금제 선택기 3개(라이트 기본 선택)와 플랜별 제공 내용 패널
  assert.equal((c.match(/type="radio" name="plan"/g) || []).length, 3);
  for (const k of ['light', 'standard', 'premium']) {
    assert.ok(c.includes(`type="radio" name="plan" value="${k}"`), k + ' 선택');
    assert.ok(c.includes(`class="inc-panel" data-plan="${k}"`), k + ' 제공 내용');
  }
  assert.ok(c.includes('value="light" data-name="라이트"') && /value="light"[^>]* checked>/.test(c));
  assert.ok(c.includes('297,000원 결제하기'));
  assert.ok(c.includes('/assets/site.20270102d.css') && c.includes('/assets/checkout.20261231b.css') && c.includes('/assets/site.20270102b.js') && c.includes('/assets/pay.20261231b.js'));
  const js = read('assets/pay.20261231b.js');
  assert.ok(js.includes("new URLSearchParams(location.search).get('plan')"), '?plan= 읽기');
  assert.ok(js.includes("form.setAttribute('data-product',r.value)"), 'data-product 갱신');
  assert.ok(js.includes("title.textContent=name+' 첫 달 바로 결제'"), '제목 갱신');
  assert.ok(js.includes("payNext.textContent='둘째 달부터의 월 관리비(월 '+won(attr('data-next'))"), '다음 달부터 갱신');
  assert.equal((c.match(/<h1[ >]/g) || []).length, 1);
  assert.ok(ld(c).some((x) => x['@type'] === 'BreadcrumbList'));
});

test('sitemap·llms.txt 에 새 주소 6개', () => {
  const sm = read('sitemap.xml'), ll = read('llms.txt');
  for (const s of SLUGS) {
    assert.ok(new RegExp(`<loc>https://aeomate.kr/${s}</loc>\\s*<lastmod>2026-12-31</lastmod>`).test(sm), s);
    assert.ok(ll.includes(`https://aeomate.kr/${s}`), s);
  }
  assert.ok(!sm.includes('/pay'));
  assert.ok(sm.includes('<loc>https://aeomate.kr/checkout</loc>'));
});

test('번트 오렌지 테마(2026-12-31): 공용 페이지는 새 CSS·로고·파비콘만 쓴다', () => {
  const pages = ['index.html', ...SLUGS.map((s) => `${s}/index.html`), 'checkout/index.html', 'pay/index.html', 'pay/success/index.html', 'pay/fail/index.html'];
  for (const f of pages) {
    const h = read(f);
    assert.ok(!h.includes('/assets/site.20261231.css'), `${f} 옛 CSS`);
    assert.ok(h.includes('/assets/site.20270102d.css') && h.includes('/assets/site.20270102b.js'), `${f} 새 CSS·JS`);
    assert.ok(!h.includes('/assets/site.20270102c.css') && !h.includes('/assets/site.20270102b.css'), `${f} 옛 c/b CSS`);
    assert.ok(!h.includes('/assets/site.20261231d.css') && !h.includes('/assets/site.20261231d.js'), `${f} 옛 d 자산`);
    assert.ok(!h.includes('/assets/site.20261231c.css') && !h.includes('/assets/site.20261231c.js'), `${f} 옛 c 자산`);
    assert.ok(h.includes('/assets/aeomate-logo-burnt.svg') && h.includes('/assets/aeomate-logo-ivory.svg'), `${f} 로고`);
    assert.ok(!h.includes('/assets/aeomate-logo.svg') && !h.includes('/assets/aeomate-logo-white.svg'), `${f} 옛 로고`);
    assert.ok(h.includes('href="/favicon-burnt.svg"'), `${f} 파비콘`);
  }
  for (const f of ['aeo-daejeon/index.html', 'guide/aeo-agency/index.html', 'terms.html', 'privacy.html', 'refund.html', 'onboarding/index.html', 'r/index.html', 'team/index.html']) {
    const h = read(f);
    assert.ok(h.includes('href="/favicon-burnt.svg"'), `${f} 파비콘`);
    assert.ok(!h.includes('/favicon.svg'), `${f} 옛 파비콘`);
  }
  const css = read('assets/site.20261231b.css');
  assert.ok(css.includes('--navy:#2B1812') && css.includes('--gold:#C84323') && css.includes('--ivory:#F7F3EA'));
  assert.ok(read('assets/checkout.20261231b.css').includes('.pick input:checked + .pick-card{border-color:var(--brand)'));
  // 캐시 호환: 옛 c 파일은 지우지 않고 남겨 둔다
  for (const f of ['assets/site.20261231c.css', 'assets/site.20261231c.js', 'assets/site.20261231d.css', 'assets/site.20261231d.js', 'assets/site.20270102a.css', 'assets/site.20270102a.js', 'assets/site.20270102b.css', 'assets/site.20270102b.js', 'assets/site.20270102c.css', 'assets/site.20270102d.css']) assert.ok(fs.existsSync(path.join(root, f)), f);
});

test('결제 페이지는 검색에서 빠진다', () => {
  const v = JSON.parse(read('vercel.json'));
  const pay = v.headers.find((x) => x.source === '/pay(.*)');
  assert.ok(pay.headers.some((x) => x.key === 'X-Robots-Tag' && x.value.includes('noindex')));
  for (const src of ['/team(.*)', '/onboarding(.*)', '/r(.*)', '/api/(.*)']) assert.ok(v.headers.some((x) => x.source === src), src);   // 기존 헤더 유지
  for (const f of ['pay/index.html', 'pay/success/index.html', 'pay/fail/index.html']) assert.ok(read(f).includes('<meta name="robots" content="noindex,nofollow">'), f);
  assert.ok(read('pay/success/index.html').includes('href="/onboarding"'));
});

test('번트 오렌지 OG 공유 이미지(카카오 2:1 · 1200×600)·/team PWA 아이콘(2026-12-31)', () => {
  // 공개 HTML 은 모두 새 OG 이미지(1200×600 번트 오렌지 단색 플랫)를 가리키고 옛 파일명은 남지 않는다
  const htmlFiles = ['index.html', ...SLUGS.map((s) => `${s}/index.html`), 'checkout/index.html', 'aeo-daejeon/index.html', 'guide/aeo-agency/index.html', 'r/index.html'];
  for (const f of htmlFiles) {
    const h = read(f);
    assert.ok(h.includes('https://aeomate.kr/assets/og-aeomate-burnt-2x1.png'), `${f} og:image`);
    assert.ok(h.includes('<meta property="og:image:width" content="1200">') && h.includes('<meta property="og:image:height" content="600">'), `${f} og:image 1200×600`);
    assert.ok(!h.includes('og-aeomate.png'), `${f} 옛 OG`);
    assert.ok(!h.includes('og-aeomate-burnt.png'), `${f} 옛 630 OG`);
  }
  const png = fs.readFileSync(path.join(root, 'assets/og-aeomate-burnt-2x1.png'));
  assert.equal(png.toString('ascii', 1, 4), 'PNG');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 600);
  assert.equal(png[25], 2, 'RGB PNG');
  // 옛 1200×630 이미지는 캐시 링크 보호로 남겨 둔다
  assert.ok(fs.existsSync(path.join(root, 'assets/og-aeomate-burnt.png')) && fs.existsSync(path.join(root, 'assets/og-aeomate.png')));
  // og.html 원본은 1200×600 번트 오렌지 단색·Pretendard 만 (옛 네이비·골드·명조·글로우·워터마크 없음)
  const og = read('og.html');
  assert.ok(og.includes('#C84323') && og.includes('aeomate-logo-ivory.svg'));
  assert.ok(og.includes('width:1200px;height:600px'));
  for (const old of ['#1E305E', '#B08C42', 'Noto Serif', 'radial-gradient', 'aeomate-logo.svg']) assert.ok(!og.includes(old), `og.html 옛 요소 ${old}`);
  // /team PWA 아이콘·manifest 도 번트 오렌지판
  const m = JSON.parse(read('team/manifest.webmanifest'));
  assert.equal(m.theme_color, '#C84323');
  assert.equal(m.background_color, '#F7F3EA');
  assert.deepEqual(m.icons.map((i) => i.src), ['/team/icon-192-burnt.png', '/team/icon-512-burnt.png', '/team/icon-maskable-512-burnt.png']);
  for (const i of m.icons) assert.ok(fs.existsSync(path.join(root, i.src.slice(1))), i.src);
  const team = read('team/index.html');
  assert.ok(team.includes('href="/team/apple-touch-icon-burnt.png"') && team.includes('src="/team/icon-192-burnt.png"'));
  assert.ok(!team.includes('/team/icon-192.png') && !team.includes('/team/apple-touch-icon.png'));
  assert.ok(fs.existsSync(path.join(root, 'team/apple-touch-icon-burnt.png')));
});

test('카운트업 제거(2026-12-31d): 홈의 가격·작은 숫자는 정적 텍스트, 카운트업 엔진은 남긴다', () => {
  const h = read('index.html');
  // 홈에는 data-count 가 한 개도 없다 — 가격·작은 숫자(6·12·24·7·3)는 처음부터 끝까지 정적 텍스트
  assert.ok(!h.includes('data-count'), 'index.html data-count 0건');
  for (const f of ['why/index.html', 'examples/index.html', 'pricing/index.html', 'sample/index.html', 'faq/index.html', 'inquiry/index.html', 'checkout/index.html']) {
    assert.ok(!read(f).includes('data-count'), f);
  }
  // 가격은 HTML 에 적힌 최종값 그대로
  assert.ok(h.includes('>70,000</span>원') && h.includes('>270,000</span>원') && h.includes('>120,000</span>원') && h.includes('>420,000</span>원') && h.includes('>190,000</span>원') && h.includes('>790,000</span>원'));
  assert.ok(h.includes('6</span> · <span class="cnt">12</span> · <span class="cnt">24</span>문항'));
  // 카운트업 엔진 자체는 그대로 — 앞으로 검증된 중요 수치(%)에 data-count 만 붙이면 바로 돈다
  const js = read('assets/site.20270102b.js');
  assert.ok(js.includes("querySelectorAll('[data-count]')"));
  assert.ok(js.includes("getAttribute('data-count')") && js.includes("getAttribute('data-text')"));
  assert.ok(js.includes('toLocaleString') && js.includes('requestAnimationFrame'));
  assert.ok(js.includes('cio.unobserve(en.target)'));
});

test('홈 섹션 스태킹 시트(2027-01-02b): 모바일은 sticky 없이 정적 겹침만 + 푸터 스태킹 제외 + 데스크톱 짧은 시트만 sticky — iOS 떨림 요인 0', () => {
  const h = read('index.html');
  const css = read('assets/site.20270102d.css');
  const js = read('assets/site.20270102b.js');
  // 1) 마크업: 홈의 주요 세로 섹션 7장만 sheet — 바탕색 교차 배치. footer 는 sheet 아님(보통 문서 흐름)
  const secs = [...h.matchAll(/<section class="([^"]*\bsheet\b[^"]*)"/g)].map((m) => m[1].split(/\s+/));
  assert.equal(secs.length, 7, '홈 sheet 섹션 7개');
  assert.deepEqual(secs.map((c) => c.find((x) => x.startsWith('sheet-'))), ['sheet-ivory', 'sheet-brand', 'sheet-white', 'sheet-sand', 'sheet-espresso', 'sheet-white', 'sheet-ivory']);
  assert.ok(h.includes('<footer>') && !h.includes('<footer class="sheet">') && !/<footer[^>]*class="[^"]*sheet/.test(h));
  // 2) CSS: 섹션만 둥근 상단 모서리(모바일 28 · 데스크톱 36) + 하이라이트 + 위쪽 그림자 + z-index 증가 — footer.sheet 규칙 없음
  assert.ok(css.includes('main > section.sheet{position:relative;z-index:1;border-radius:36px 36px 0 0;box-shadow:inset 0 1px 0 rgba(255,255,255,.65),0 -20px 44px -18px rgba(43,24,18,.16)}'));
  assert.ok(css.includes('main > section.sheet{border-radius:28px 28px 0 0}'));
  for (let i = 1; i <= 7; i++) assert.ok(css.includes(`main > section.sheet:nth-of-type(${i}){z-index:${i}}`), 'z-index ' + i);
  assert.ok(!css.includes('footer.sheet'));
  assert.ok(css.includes('footer{position:relative;z-index:1}'));
  assert.ok(!/\bfooter\s*\{[^}]*margin-top/.test(css), '푸터는 겹침(음수 마진) 없음');
  assert.ok(css.includes('.mbar{display:flex;gap:8px;position:fixed;left:0;right:0;bottom:0;z-index:60'));
  assert.ok(css.includes('z-index:50;background:color-mix'));               // 헤더
  // 3) 바탕색
  assert.ok(css.includes('main > section.sheet.sheet-ivory{background:var(--ivory)}'));
  assert.ok(css.includes('main > section.sheet.sheet-white{background:#FFFDF9}'));
  assert.ok(css.includes('main > section.sheet.sheet-sand{background:#EFE7DA}'));
  assert.ok(css.includes('main > section.sheet.sheet-brand{background:var(--brand)'));
  assert.ok(css.includes('main > section.sheet.sheet-espresso{background:var(--espresso)'));
  // 딥 에스프레소 시트 글자 대비(밝은 글자)
  assert.ok(css.includes('main > section.sheet-espresso h2{color:#FFF8EC}'));
  assert.ok(css.includes('main > section.sheet-espresso .sub{color:rgba(255,248,236,.84)}'));
  // 4) 스태킹(2027-01-02b): iOS Safari 떨림의 원인이던 동적 뷰포트 단위·음수 top·sticky 를 모바일에서 전부 뺐다
  assert.ok(!/dvh|svh|100vh/.test(css), '동적 뷰포트 단위 없음');
  assert.ok(!/calc\(\s*100/.test(css.split('2027-01-02b 홈 —')[1] || ''), '스태킹 블록에 calc(100…) 없음');
  const sheetRules = [...css.matchAll(/[^{}\n]*section\.sheet[^{}\n]*\{[^{}\n]*\}/g)].map((m) => m[0]);
  assert.ok(sheetRules.length >= 8);
  assert.ok(sheetRules.every((r) => !/calc\(|dvh|svh|(?:^|[;{\s])top:\s*-/.test(r)), 'sheet 규칙에 동적 단위·calc·음수 top 없음');
  // 모바일(≤768px): position:relative + 정적 음수 마진(-18px) 겹침 + z-index 오름차순뿐 — 스크롤 중 움직이는 레이어 0
  assert.ok(css.includes('html.js-stack main > section.sheet{position:relative}'));
  assert.ok(css.includes('html.js-stack main > section.sheet + section.sheet{margin-top:-18px}'));
  assert.ok(css.includes('@media(max-width:768px){\n  /* 겹침 18px 만큼 아래 여백을 보충 — 글자가 다음 카드에 가리지 않게 */\n  html.js-stack main > section.sheet.sheet-brand ul{padding-bottom:40px}\n}'));
  // section.sheet 에 position:sticky 를 거는 규칙은 오직 하나 — 데스크톱(마우스가 있는 >768px)의 짧은 시트(.sheet-fit)만,
  // 고정 상수 top: var(--header-h)(헤더 높이)로 붙는다. 음수 top·동적 단위·JS 계산 없음.
  const stickySheetRules = [...css.matchAll(/[^{}\n]*section\.sheet[^{}\n]*\{[^{}\n]*position:\s*sticky[^{}\n]*\}/g)].map((m) => m[0].trim());
  assert.deepEqual(stickySheetRules, ['html.js-stack main > section.sheet.sheet-fit{position:sticky;top:var(--header-h,0px)}']);
  assert.ok(css.includes('@media(min-width:769px) and (hover:hover) and (pointer:fine){\n  html.js-stack main > section.sheet.sheet-fit{position:sticky;top:var(--header-h,0px)}\n}'));
  // 스크롤을 흔들던 요인 제거: 스크롤 진행도(--stack-p)·scale transform·will-change·어둠 오버레이·뷰포트 높이 스페이서
  assert.ok(!css.includes('--stack-p') && !css.includes('will-change:transform') && !css.includes('js-stack-motion') && !css.includes('main::after'));
  assert.ok(!css.includes('scale(calc(1 - .035'));
  assert.ok(!css.includes('--h,0px'));
  assert.ok(css.includes('html,body{overflow-x:clip}') && css.includes('main{overflow-x:clip}'));
  assert.ok(!/html[^{]*\{[^}]*overflow:hidden/.test(css));
  // 모바일 헤더·하단 바는 backdrop-filter blur 대신 같은 색 불투명 배경 — 스크롤 중 매 프레임 흐림 재합성 방지
  assert.ok(css.includes('.nav{background:var(--ivory);-webkit-backdrop-filter:none;backdrop-filter:none}'));
  assert.ok(css.includes('.mbar{background:var(--ivory);-webkit-backdrop-filter:none;backdrop-filter:none}'));
  // 보조 등장 모션은 가볍게 유지
  assert.ok(css.includes('html.js-motion .rv{opacity:0'));
  assert.ok(css.includes('@keyframes aeomateHeroIn'));
  assert.ok(!h.includes('class="rv'));
  // 5) JS: 스크롤·리사이즈 리스너 없이 헤더(--header-h)·하단바(--bar-h) 높이와 '한 화면에 들어오는 짧은 시트'(.sheet-fit)만 본다
  assert.ok(js.includes('main.children') && js.includes("el.classList.contains('sheet')"));
  assert.ok(js.includes("root.classList.add('js-stack')"));
  assert.ok(js.includes("root.style.setProperty('--header-h',headerH+'px')") && js.includes("root.style.setProperty('--bar-h',barH+'px')"));
  assert.ok(js.includes("secs[i].classList.add('sheet-fit')") && js.includes("secs[i].classList.remove('sheet-fit')"));
  assert.ok(!js.includes("setProperty('--h'"), '섹션 높이(--h)를 넘기지 않는다');
  assert.ok(!js.includes('--stack-top') && !js.includes('--stack-p') && !js.includes('js-stack-motion'));
  assert.ok(!js.includes("addEventListener('scroll'") && !js.includes("addEventListener('resize'"));
  assert.ok(js.includes('ResizeObserver') && js.includes('document.fonts.ready') && js.includes("document.addEventListener('aeomate:layout'"));
  // 히어로 탭 전환으로 높이가 바뀌면 다시 실측하도록 이벤트를 쏜다
  assert.ok(js.includes("new CustomEvent('aeomate:layout')"));
  // #top 앵커는 문서 맨 위 span — '맨 위로'가 중간에서 멈추지 않는다
  assert.ok(h.includes('<span id="top" aria-hidden="true"></span>'));
  assert.ok(!h.includes('class="hero sheet sheet-ivory" id="top"'));
});

test('업종 예시(2027-01-02): 병원·의료·노무·세무·회계·법무 예시는 공개 페이지에서 뺀다', () => {
  const files = ['index.html', ...SLUGS.map((s) => `${s}/index.html`), 'checkout/index.html', 'aeo-daejeon/index.html', 'guide/aeo-agency/index.html', 'onboarding/index.html', 'pay/index.html', 'pay/success/index.html', 'pay/fail/index.html', 'llms.txt'];
  const bad = /병원|의원|치과|한의원|약국|피부과|성형외과|노무|세무|회계|법무|변호사|변리사|행정사|의료광고|병의원/;
  for (const f of files) assert.ok(!bad.test(read(f)), `${f} 에 남은 업종 표현`);
  const ex = read('examples/index.html');
  assert.ok(ex.includes('id="ex-p-fit"') && !ex.includes('id="ex-p-med"') && !ex.includes('id="ex-p-pro"'));
  // 법적 문서(이용약관·개인정보처리방침)의 법률 문구는 보존한다
  assert.ok(read('terms.html').includes('「의료법」'));
  assert.ok(read('privacy.html').includes('세무 관련 기록'));
});

test('Pretendard 1종 통일 (2027-01-02d): Paperlogy 제거 — 제목 700·자간 -0.03em 당근 SEED 스타일, 본문·숫자는 tabular-nums', () => {
  const css = read('assets/site.20270102d.css');
  // Paperlogy 웹폰트·@font-face 완전 제거
  assert.ok(!/Paperlogy|projectnoonnu|@font-face/.test(css), 'Paperlogy·@font-face 제거');
  assert.ok(css.includes("--display:'Pretendard Variable',Pretendard,-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif"));
  assert.ok(css.includes("--sans:'Pretendard Variable',Pretendard"));
  assert.ok(!/Noto Serif|Nanum Myeongjo/.test(css));
  // 큰 제목은 Pretendard(var(--display)) + 700 + 자간 -.03em (800·900 금지)
  const headings = ['h1.hero-h', '.sec h2', '.sec h1', '.inq-copy h1', '.pay-card h1', '.plan h3', '.report h3', '.live-panel h3', '.brand .b2', '.band b', '.price-sum b'];
  for (const sel of headings) {
    const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const all = [...css.matchAll(new RegExp(`(?:^|\\n)\\s*${esc}\\{[^{}]*\\}`, 'g'))].map((x) => x[0]);
    assert.ok(all.length >= 1, sel + ' 규칙');
    const rule = all.find((r) => r.includes('font-family:var(--display)'));
    assert.ok(rule, sel + ' Pretendard(var(--display))');
    assert.ok(rule.includes('font-weight:700'), sel + ' 700');
    assert.ok(/letter-spacing:-\.03em/.test(rule), sel + ' 자간 -.03em');
    assert.ok(!/font-weight:(800|900)/.test(rule), sel + ' 800/900 금지');
  }
  // 작은 숫자·칩·가격은 Pretendard(var(--sans)) + tabular-nums 유지 (강조 숫자 700~800)
  for (const rule of ['.ai-row .r{font-family:var(--sans)', '.card .no{display:block;font-family:var(--sans)', '.step .no{font-family:var(--sans)', '.inq-list li .n{font-family:var(--sans)', '.price{font-family:var(--sans);font-variant-numeric:tabular-nums', '.kpi strong{display:block;font-family:var(--sans);font-variant-numeric:tabular-nums', '.sum3 strong{display:block;font-family:var(--sans);font-variant-numeric:tabular-nums', '.contact-box a{display:inline-block;font-family:var(--sans);font-weight:700;font-variant-numeric:tabular-nums']) assert.ok(css.includes(rule), rule);
  assert.ok(/\.price\{[^}]*font-weight:800/.test(css), '가격 숫자 800 유지');
  // 공용 11개 페이지: d CSS 만 참조(c 이하 옛 파일 참조 없음), Google Fonts·명조 없음
  const pages = ['index.html', ...SLUGS.map((x) => `${x}/index.html`), 'checkout/index.html', 'pay/index.html', 'pay/success/index.html', 'pay/fail/index.html'];
  for (const f of pages) {
    const h = read(f);
    assert.ok(h.includes('/assets/site.20270102d.css') && !h.includes('/assets/site.20270102c.css') && !h.includes('/assets/site.20270102b.css'), `${f} d CSS`);
    assert.ok(!/fonts\.(googleapis|gstatic)\.com|Noto\+Serif|Noto Serif KR/.test(h), `${f} Google Fonts/명조 제거`);
  }
  // 자체 CSS 페이지도 Pretendard 1종 — Paperlogy @font-face·참조 0, Pretendard 스택·웹폰트 로드 유지
  for (const f of ['aeo-daejeon/index.html', 'guide/aeo-agency/index.html', 'onboarding/index.html', 'r/index.html', 'privacy.html', 'refund.html', 'terms.html']) {
    const h = read(f);
    assert.ok(!/Paperlogy|projectnoonnu|@font-face|--serif/.test(h), `${f} Paperlogy 잔재 0`);
    assert.ok(h.includes("--display:'Pretendard Variable',Pretendard") && h.includes('pretendardvariable-dynamic-subset.min.css'), `${f} Pretendard`);
    assert.ok(!/Noto Serif|Nanum Myeongjo|Noto\+Serif|fonts\.(googleapis|gstatic)\.com/.test(h), `${f} 옛 글꼴 제거`);
  }
  const team = read('team/index.html');
  assert.ok(!/Paperlogy|projectnoonnu|@font-face|--serif/.test(team), 'team Paperlogy 잔재 0');
  assert.ok(team.includes('pretendardvariable-dynamic-subset.min.css') && team.includes("--sans:'Pretendard Variable',Pretendard"), 'team Pretendard 웹폰트');
  // 옛 c CSS 는 캐시 호환용으로 남긴다
  assert.ok(fs.existsSync(path.join(root, 'assets/site.20270102c.css')) && fs.existsSync(path.join(root, 'assets/site.20270102d.css')));
});
