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
    assert.ok(h.includes('/assets/site.20261231c.css') && h.includes('/assets/site.20261231c.js'), s);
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
  assert.ok(c.includes('/assets/site.20261231c.css') && c.includes('/assets/checkout.20261231b.css') && c.includes('/assets/site.20261231c.js') && c.includes('/assets/pay.20261231b.js'));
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
    assert.ok(h.includes('/assets/site.20261231c.css'), `${f} 새 CSS`);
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

test('모바일 여백·스크롤 모션(2026-12-31): 공통 스크립트·스타일에 모션·카운트업·reduced-motion 폴백이 있다', () => {
  const css = read('assets/site.20261231c.css');
  const js = read('assets/site.20261231c.js');
  // JS가 붙인 html.js-motion일 때만 숨겨 두고, 실패하면 그대로 보인다
  assert.ok(css.includes('html.js-motion .rv{opacity:0'));
  assert.ok(css.includes('html.js-motion .rv.in{opacity:1'));
  assert.ok(css.includes('prefers-reduced-motion:reduce'));
  assert.ok(css.includes('font-variant-numeric:tabular-nums'));
  assert.ok(css.includes('cubic-bezier(.22,.61,.36,1)'));
  assert.ok(js.includes('window.IntersectionObserver') && js.includes("matchMedia('(prefers-reduced-motion: reduce)')"));
  assert.ok(js.includes('data-count') && js.includes("root.classList.add('js-motion')"));
  assert.ok(js.includes('toLocaleString') && js.includes('io.unobserve(en.target)'));
  // 홈: 실제 문구 숫자에만 카운트업, 최종값은 HTML에 그대로
  const h = read('index.html');
  for (const n of ['6', '12', '24', '70000', '270000', '120000', '420000', '190000', '790000', '7', '3']) assert.ok(h.includes(`data-count="${n}"`), 'data-count ' + n);
  assert.ok(h.includes('>70,000</span>원') && h.includes('>270,000</span>원') && h.includes('>790,000</span>원'));
  const counts = [...h.matchAll(/<span class="cnt" data-count="(\d+)">([^<]+)<\/span>/g)];
  assert.ok(counts.length >= 10, String(counts.length));
  for (const m of counts) assert.equal(m[2], Number(m[1]).toLocaleString('en-US'), m[0]);
  // 첫 화면(히어로)은 스크롤 대기 없이 CSS 입장 애니메이션만
  assert.ok(css.includes('@keyframes aeomateHeroIn'));
  assert.ok(!h.includes('class="rv'));
});
