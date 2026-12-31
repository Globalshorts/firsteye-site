// 에오메이트 팀 미니 CRM 프록시 — 브라우저와 서울 라임 서버(158.247.226.251:8787) 사이.
//
// 하는 일
//   1. 화면이 부르는 `/api/crm?p=leads/12/logs` 를 서버의 `/aeo/crm/leads/12/logs` 로 옮긴다.
//      AI 무료 진단표: `audits`·`audits/7`(팀) · `public-audit/<공유키>`(aeomate.kr/r/ 원장님 공개 페이지).
//      사장님 온보딩 접수(`onboarding`, `onboarding/3/photos/1`)도 같은 경로로 넘긴다(사진은 바이너리 그대로).
//      고객 관리 6테이블 읽기: `clients`(계약 목록)·`db/overview`(현황) — 팀 토큰 필요.
//      `billing/paid`(결제→계약 반영)는 여기 넣지 않는다 — 서버-서버 전용이라 Vercel 함수가 직접 부른다.
//   2. 서버-서버 비밀키(AEO_TRACK_SECRET)는 여기(Vercel 환경변수)에만 있고 브라우저로 나가지 않는다.
//   3. 사람 인증(팀원별 PIN → 세션 토큰)은 서버가 한다. 이 함수는 토큰을 그대로 넘기기만 한다.
//
// 환경변수: AEO_COLLECT_URL(예: http://158.247.226.251:8787/aeo/collect), AEO_TRACK_SECRET
// audits(진단표 만들기·조회, 팀원 토큰 필요) · public-audit/<공유키>(원장님 공개 진단표, 토큰 없음)
// · public-audit/<공유키>/inquire(진단표 하단 상담 신청 — 서버가 허니팟·IP 횟수 제한)
const SUB = /^(?:(?:login|logout|me|meta|health|leads|members|clients)(?:\/\d+(?:\/logs)?)?|db\/overview|onboarding(?:\/\d+(?:\/photos\/\d+)?)?|audits(?:\/\d+)?|public-audit\/[A-Za-z0-9_-]{8,40}(?:\/inquire)?)$/;
const MAX_BODY = 64 * 1024;
const RATE = { windowMs: 60_000, max: 150 };
const hits = new Map(); // 인스턴스 메모리 기준(정확한 전역 제한은 아님 — 폭주 완화용)

function limited(ip) {
  const now = Date.now();
  const row = hits.get(ip) || { start: now, n: 0 };
  if (now - row.start> RATE.windowMs) { row.start = now; row.n = 0; }
  row.n += 1;
  hits.set(ip, row);
  if (hits.size > 5000) hits.clear();
  return row.n> RATE.max;
}

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  const url = new URL(req.url, 'http://local');
  const sub = String(url.searchParams.get('p') || 'leads').replace(/^\/+|\/+$/g, '');

  if (url.searchParams.get('diag') === '1') {
    res.status(200).json({
      ok: true,
      collect: Boolean(process.env.AEO_COLLECT_URL),
      secret: Boolean(process.env.AEO_TRACK_SECRET),
    });
    return;
  }
  if (!SUB.test(sub)) {
    res.status(404).json({ ok: false, error: 'not found' });
    return;
  }
  const collect = process.env.AEO_COLLECT_URL;
  const secret = process.env.AEO_TRACK_SECRET;
  if (!collect || !secret) {
    res.status(503).json({ ok: false, error: '프록시 설정이 없습니다(관리자에게 알려 주세요)' });
    return;
  }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (limited(ip || '-')) {
    res.status(429).json({ ok: false, error: '요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요' });
    return;
  }

  const origin = new URL(collect).origin;
  const query = new URLSearchParams(url.searchParams);
  query.delete('p');
  query.delete('diag');
  const target = `${origin}/aeo/crm/${sub}${query.toString() ? '?' + query.toString() : ''}`;

  const headers = { 'X-AEO-Secret': secret, 'Content-Type': 'application/json' };
  const token = req.headers['x-team-token'];
  if (token) headers['X-Team-Token'] = String(token);
  if (ip) headers['X-Forwarded-For'] = ip;

  let body;
  if (req.method !== 'GET' && req.method !== 'DELETE') {
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
    if (raw.length> MAX_BODY) {
      res.status(413).json({ ok: false, error: 'too large' });
      return;
    }
    body = raw || '{}';
  }

  try {
    const r = await fetch(target, {
      method: req.method,
      headers,
      body,
      signal: AbortSignal.timeout(12_000),
    });
    const ctype = r.headers.get('content-type') || '';
    if (!ctype.includes('application/json')) {
      // 온보딩 사진 같은 바이너리 응답 — JSON 파서를 거치지 않고 그대로 내보낸다.
      const buf = Buffer.from(await r.arrayBuffer());
      res.statusCode = r.status;
      res.setHeader('Content-Type', ctype || 'application/octet-stream');
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'private, no-store');
      res.end(buf);
      return;
    }
    const text = await r.text();
    let data;
    try { data = JSON.parse(text); } catch (e) { data = { ok: false, error: 'bad upstream' }; }
    res.status(r.status).json(data);
  } catch (e) {
    res.status(502).json({ ok: false, error: '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요' });
  }
};
