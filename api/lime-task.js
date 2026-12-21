// 에오메이트 지시서 직송 프록시 — 레몬(승호 님의 피클 AI 비서)과 서울 라임 서버(158.247.226.251:8787) 사이.
//
// 하는 일
//   1. 레몬이 부르는 `POST /api/lime-task` 를 서울 서버의 `POST /aeo/lime/task` 로 옮긴다.
//      (본문 `{ site, title, instruction, mode: "auto"|"approve", ref }` — 세바음 사이트 개선 지시서)
//   2. 부르는 쪽 인증은 헤더 `X-Lime-Key` 를 Vercel 환경변수 `LIME_TASK_KEY` 와 상수시간 비교한다.
//      서버-서버 비밀키(AEO_TRACK_SECRET)는 여기(Vercel 환경변수)에만 있고 브라우저·밖으로 나가지 않는다.
//   3. 응답은 서울 서버의 상태코드·JSON 을 그대로 돌려준다. 연결 실패·응답 깨짐은 502.
//
// 환경변수: AEO_COLLECT_URL(예: http://158.247.226.251:8787/aeo/collect), AEO_TRACK_SECRET, LIME_TASK_KEY
// 계약 문서: ai-ceo 저장소 docs/lime-task-endpoint.md
const crypto = require('node:crypto');

const MAX_BODY = 64 * 1024; // 본문 전체 상한(프록시·서버 같은 값)
const MAX_INSTRUCTION = 32 * 1024; // 지시서(마크다운) 상한 — UTF-8 바이트
const MAX_TITLE = 200;
const MAX_REF = 200;
const MAX_SITE = 100;
const SITE_RE = /^[a-z0-9][a-z0-9.-]{1,99}$/;
const MODES = new Set(['auto', 'approve']);
const RATE = { windowMs: 60_000, max: 60 };
const hits = new Map(); // 인스턴스 메모리 기준(정확한 전역 제한은 아님 — 폭주 완화용)

function limited(ip) {
  const now = Date.now();
  const row = hits.get(ip) || { start: now, n: 0 };
  if (now - row.start > RATE.windowMs) { row.start = now; row.n = 0; }
  row.n += 1;
  hits.set(ip, row);
  if (hits.size > 5000) hits.clear();
  return row.n > RATE.max;
}

// 길이가 달라도 같은 시간에 비교하도록 해시 뒤 timingSafeEqual 한다.
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a), 'utf8').digest();
  const hb = crypto.createHash('sha256').update(String(b), 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ ok: false, error: 'method not allowed' });
    return;
  }
  const expected = process.env.LIME_TASK_KEY || '';
  if (!expected) {
    res.status(503).json({ ok: false, error: 'lime task key not configured' });
    return;
  }
  const given = String(req.headers['x-lime-key'] || '');
  if (!given || !safeEqual(given, expected)) {
    res.status(401).json({ ok: false, error: 'unauthorized' });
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
  const declared = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(declared) && declared > MAX_BODY) {
    res.status(413).json({ ok: false, error: 'too large' });
    return;
  }

  let raw;
  if (typeof req.body === 'string') raw = req.body;
  else raw = JSON.stringify(req.body === undefined || req.body === null ? {} : req.body);
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY) {
    res.status(413).json({ ok: false, error: 'too large' });
    return;
  }
  let data;
  try {
    data = JSON.parse(raw || '{}');
  } catch (e) {
    res.status(400).json({ ok: false, error: 'JSON 아님' });
    return;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    res.status(400).json({ ok: false, error: 'JSON 객체 아님' });
    return;
  }

  const site = String(
    data.site === undefined || data.site === null || String(data.site).trim() === '' ? 'sebaeum.com' : data.site
  ).trim().toLowerCase();
  const title = typeof data.title === 'string' ? data.title.trim() : '';
  const instruction = typeof data.instruction === 'string' ? data.instruction : '';
  const mode = typeof data.mode === 'string' ? data.mode.trim() : '';
  const ref = data.ref === undefined || data.ref === null ? '' : String(data.ref).trim();

  if (site.length > MAX_SITE || !SITE_RE.test(site)) {
    res.status(400).json({ ok: false, error: 'site 형식이 올바르지 않습니다' });
    return;
  }
  if (!title || title.length > MAX_TITLE) {
    res.status(400).json({ ok: false, error: 'title 이 비었거나 너무 깁니다(최대 200자)' });
    return;
  }
  if (!instruction.trim()) {
    res.status(400).json({ ok: false, error: 'instruction 이 비어 있습니다' });
    return;
  }
  if (Buffer.byteLength(instruction, 'utf8') > MAX_INSTRUCTION) {
    res.status(413).json({ ok: false, error: 'instruction 이 너무 큽니다(최대 32KB)' });
    return;
  }
  if (!MODES.has(mode)) {
    res.status(400).json({ ok: false, error: 'mode 는 auto 또는 approve 여야 합니다' });
    return;
  }
  if (ref.length > MAX_REF) {
    res.status(400).json({ ok: false, error: 'ref 가 너무 깁니다(최대 200자)' });
    return;
  }

  // 서울 서버의 /aeo/* 주소는 AEO_COLLECT_URL 과 같은 origin 을 쓴다(/api/crm 과 같은 규칙).
  let target;
  try {
    target = new URL(collect).origin + '/aeo/lime/task';
  } catch (e) {
    res.status(503).json({ ok: false, error: 'AEO_COLLECT_URL 형식이 올바르지 않습니다' });
    return;
  }
  const payload = JSON.stringify({ site, title, instruction, mode, ref });
  try {
    const r = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-AEO-Secret': secret },
      body: payload,
      signal: AbortSignal.timeout(8000),
    });
    const text = await r.text();
    let out;
    try { out = JSON.parse(text); } catch (e) { out = null; }
    if (!out || typeof out !== 'object' || Array.isArray(out)) {
      res.status(502).json({ ok: false, error: '서버 응답을 읽지 못했습니다' });
      return;
    }
    res.status(r.status).json(out);
  } catch (e) {
    res.status(502).json({ ok: false, error: '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요' });
  }
};
