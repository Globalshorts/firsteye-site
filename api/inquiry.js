// 에오메이트(aeomate.kr) 무료 진단 신청 접수
// 브라우저 폼(JSON)을 받아, 설정되어 있으면 라임 수집 서버(AEO_COLLECT_URL)로 넘기고
// 설정이 없어도 신청 자체는 실패하지 않게 처리합니다. (접수 내용은 함수 로그에도 남습니다)
// 라임(ai-ceo) 서버의 사이트 슬러그·기존 문의 기록과 이어지도록 슬러그는 'firsteye' 그대로 둡니다.
// 화면·도메인 표시만 aeomate.kr 로 바꿉니다.
const SLUG = 'firsteye';

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const raw = typeof req.body === 'string' ? req.body : '';
  try { return JSON.parse(raw); } catch (e) {}
  try { return Object.fromEntries(new URLSearchParams(raw)); } catch (e) {}
  return {};
}

function clean(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'method not allowed' });
    return;
  }
  const body = readBody(req) || {};

  // 허니팟: 숨긴 칸이 채워졌으면 스팸으로 보고 조용히 성공 처리
  if (clean(body.website, 200)) {
    res.status(200).json({ ok: true, delivered: false });
    return;
  }

  const data = {
    company: clean(body.company, 60),
    industry: clean(body.industry, 60),
    phone: clean(body.phone, 20),
    plan: clean(body.plan, 40) || '무료 진단 먼저',
    memo: clean(body.memo, 1000),
    path: clean(body.path, 200),
  };
  if (!data.company || !data.industry || !data.phone) {
    res.status(400).json({ ok: false, error: 'missing fields' });
    return;
  }

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const record = {
    type: 'inquiry',
    slug: SLUG,
    source: 'aeomate-site',
    site: 'aeomate.kr',
    ip,
    ua: String(req.headers['user-agent'] || '').slice(0, 300),
    referrer: clean(req.headers.referer, 300),
    created_at: new Date().toISOString(),
    ...data,
  };

  // 접수 내역은 항상 함수 로그에 남깁니다 (Vercel > firsteye-site > Logs).
  console.log('[aeomate:inquiry]', JSON.stringify(record));

  const target = process.env.AEO_COLLECT_URL;
  const secret = process.env.AEO_TRACK_SECRET;
  let delivered = false;
  if (target && secret) {
    try {
      const r = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AEO-Secret': secret },
        body: JSON.stringify(record),
        signal: AbortSignal.timeout(8000),
      });
      delivered = r.ok;
    } catch (e) {
      delivered = false;
    }
  }

  res.status(200).json({ ok: true, delivered });
};
