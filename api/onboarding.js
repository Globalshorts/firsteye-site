// 에오메이트(aeomate.kr) 사장님 직접 입력 폼 접수 — /onboarding → 서울 라임 서버 POST /aeo/onboarding
//
// 하는 일
//   1. 브라우저가 보낸 JSON(텍스트 + 1600px JPEG 로 줄인 사진 data URL)을 검사한다.
//   2. 서버-서버 비밀키(AEO_TRACK_SECRET)는 여기(Vercel 환경변수)에만 있고 브라우저로 나가지 않는다.
//   3. 서울 서버(158.247.226.251:8787)로 넘기고 결과를 그대로 돌려준다.
//
// 환경변수: AEO_COLLECT_URL(예: http://158.247.226.251:8787/aeo/collect), AEO_TRACK_SECRET
const MAX_BODY = 4.5 * 1024 * 1024; // Vercel 함수 본문 한도 — 사진 5장(장당 ~550KB 이하)이면 넉넉히 들어온다
const MAX_PHOTOS = 5;
const RATE = { windowMs: 10 * 60_000, max: 6 };
const hits = new Map(); // 인스턴스 메모리 기준(폭주 완화용)

function limited(ip) {
  const now = Date.now();
  const row = hits.get(ip) || { start: now, n: 0 };
  if (now - row.start > RATE.windowMs) { row.start = now; row.n = 0; }
  row.n += 1;
  hits.set(ip, row);
  if (hits.size > 5000) hits.clear();
  return row.n > RATE.max;
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const raw = typeof req.body === 'string' ? req.body : '';
  try { return JSON.parse(raw); } catch (e) {}
  return null;
}

function clean(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function fail(res, status, error) {
  res.status(status).json({ ok: false, error });
}

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    fail(res, 405, 'method not allowed');
    return;
  }

  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BODY) {
    fail(res, 413, '사진 용량이 너무 큽니다. 사진을 몇 장 줄여 다시 시도해 주세요');
    return;
  }
  const body = readBody(req);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    fail(res, 400, '요청 형식이 올바르지 않습니다');
    return;
  }

  // 허니팟: 숨긴 칸이 채워졌으면 스팸으로 보고 조용히 성공 처리
  if (clean(body.website, 200)) {
    res.status(200).json({ ok: true });
    return;
  }

  const company = clean(body.company, 60);
  const phone = clean(body.phone, 20);
  const digits = phone.replace(/\D/g, '');
  if (!company) { fail(res, 400, '상호명을 입력해 주세요'); return; }
  if (digits.length < 9) { fail(res, 400, '연락처를 올바르게 입력해 주세요'); return; }

  const photos = Array.isArray(body.photos) ? body.photos : [];
  if (photos.length > MAX_PHOTOS) {
    fail(res, 400, `사진은 최대 ${MAX_PHOTOS}장까지 올릴 수 있습니다`);
    return;
  }
  for (let i = 0; i < photos.length; i++) {
    const p = photos[i];
    if (!p || typeof p !== 'object' || typeof p.data !== 'string' || !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(p.data)) {
      fail(res, 400, `${i + 1}번째 사진을 읽지 못했습니다. 다시 선택해 주세요`);
      return;
    }
  }

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (limited(ip || '-')) {
    fail(res, 429, '접수가 너무 많습니다. 잠시 뒤 다시 시도해 주세요');
    return;
  }

  const collect = process.env.AEO_COLLECT_URL;
  const secret = process.env.AEO_TRACK_SECRET;
  if (!collect || !secret) {
    fail(res, 503, '접수 서버가 설정되지 않았습니다. 카톡으로 알려 주세요');
    return;
  }

  let raw;
  try {
    raw = JSON.stringify({ ...body, company, phone });
  } catch (e) {
    fail(res, 400, '요청 형식이 올바르지 않습니다');
    return;
  }
  if (raw.length > MAX_BODY) {
    fail(res, 413, '사진 용량이 너무 큽니다. 사진을 몇 장 줄여 다시 시도해 주세요');
    return;
  }

  let target;
  try {
    target = new URL(collect).origin + '/aeo/onboarding';
  } catch (e) {
    fail(res, 503, '접수 서버 주소가 올바르지 않습니다');
    return;
  }

  try {
    const headers = {
      'Content-Type': 'application/json',
      'X-AEO-Secret': secret,
      'User-Agent': String(req.headers['user-agent'] || '').slice(0, 300),
    };
    if (ip) headers['X-Forwarded-For'] = ip;
    if (req.headers.referer) headers.Referer = String(req.headers.referer).slice(0, 300);
    const r = await fetch(target, {
      method: 'POST',
      headers,
      body: raw,
      signal: AbortSignal.timeout(25000),
    });
    const text = await r.text();
    let data;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    if (!data || typeof data !== 'object') {
      fail(res, 502, '접수 서버 응답을 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요');
      return;
    }
    res.status(r.status).json(data);
  } catch (e) {
    fail(res, 502, '접수 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요');
  }
};
