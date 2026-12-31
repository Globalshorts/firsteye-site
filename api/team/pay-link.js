// /api/team/pay-link — /team(팀 미니 CRM)의 미니멀 '결제 링크' 발급.
//
//   POST, 헤더 X-Team-Token: <팀 로그인 토큰> (api/crm.js 와 같은 팀 세션 토큰)
//     본문 { company, phone, product: "light"|"standard"|"premium"|"custom", amount, expiresDays? }
//       · amount 는 부가세 포함 원 단위 정수(1,000원 이상)
//     응답 { ok, url: "https://aeomate.kr/pay?t=…", token, expiresAt, total, orderName }
//
//   팀 인증: 토큰을 서울 CRM 서버(/aeo/crm/me)에 그대로 넘겨 유효한 팀원인지 확인한다(api/crm.js 와 같은 방식).
//   토큰이 없거나 틀리면 401 — 이 함수는 그 밖의 어떤 요청도 받지 않는다.
//   PAY_ADMIN_KEY 는 쓰지 않는다. api/pay/link.js 의 build() 로 서버가 직접 링크를 만들어
//   Upstash Redis(pay:link:{token})에 저장한다. 비밀값은 환경변수에서만 읽고 응답·로그에 남기지 않는다.
'use strict';
const P = require('../_lib/pay');
const link = require('../pay/link');

const MIN_AMOUNT = 1000;
const MAX_AMOUNT = 100000000;   // 1억 — 자릿수 실수로 큰 금액 링크가 나가지 않게
const PRODUCTS = ['light', 'standard', 'premium', 'custom'];

function authConfig() {
  const collect = (process.env.AEO_COLLECT_URL || '').trim();
  const secret = (process.env.AEO_TRACK_SECRET || '').trim();
  if (!collect || !secret) return null;
  try { return { meUrl: new URL(collect).origin + '/aeo/crm/me', secret }; } catch (e) { return null; }
}

/** 팀 토큰을 서울 CRM 서버(/aeo/crm/me)에 물어 유효한 팀원인지 확인한다. */
async function verifyTeamToken(token, fetchImpl) {
  const cfg = authConfig();
  if (!cfg) return { ok: false, status: 503, error: '팀 인증 설정이 없습니다.' };
  let r;
  try {
    r = await (fetchImpl || fetch)(cfg.meUrl, {
      headers: { 'X-AEO-Secret': cfg.secret, 'X-Team-Token': String(token), 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    return { ok: false, status: 502, error: '팀 인증 서버에 연결하지 못했습니다.' };
  }
  if (r.status === 401 || r.status === 403) return { ok: false, status: 401, error: 'unauthorized' };
  if (!r.ok) return { ok: false, status: 502, error: '팀 인증 서버 오류입니다.' };
  const d = await r.json().catch(() => null);
  const member = d && d.member;
  if (!member || !member.name || member.active === false) return { ok: false, status: 401, error: 'unauthorized' };
  return { ok: true, member };
}

/** 본문 → 저장할 링크. 입력이 잘못되면 오류 메시지를 던진다. */
function buildLink(body, member, now) {
  const company = P.clean(body.company, 60);
  if (!company) throw new Error('업체명을 적어 주세요.');
  const phone = P.digits(body.phone);
  if (phone.length < 8) throw new Error('연락처를 정확히 적어 주세요.');
  const product = P.clean(body.product, 20) || 'light';
  if (PRODUCTS.indexOf(product) < 0) throw new Error('상품은 라이트·스탠다드·프리미엄·직접 입력 중 하나입니다.');
  const rawAmount = typeof body.amount === 'number' ? body.amount : Number(String(body.amount == null ? '' : body.amount).replace(/[^0-9]/g, ''));
  if (!Number.isInteger(rawAmount) || rawAmount < MIN_AMOUNT) throw new Error('결제 금액은 1,000원 이상이어야 합니다.');
  if (rawAmount > MAX_AMOUNT) throw new Error('결제 금액이 너무 큽니다.');
  const days = Math.min(30, Math.max(1, Math.round(Number(body.expiresDays) || 7)));
  return link.build({ customer: company, phone, plan: product, total: rawAmount, expiresInDays: days,
                      memo: '팀 결제 링크 · ' + (member && member.name ? member.name : '') }, now);
}

async function handle(req, res, deps) {
  deps = deps || {};
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return P.send(res, 405, { ok: false, error: 'method not allowed' });

  const token = String((req.headers && req.headers['x-team-token']) || '').trim();
  if (!token) return P.send(res, 401, { ok: false, error: 'unauthorized' });
  if (P.limited(P.clientIp(req), 40, 10 * 60 * 1000)) return P.send(res, 429, { ok: false, error: '요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' });

  let auth;
  try { auth = await (deps.verify || verifyTeamToken)(token); } catch (e) { auth = { ok: false, status: 502, error: '팀 인증 서버에 연결하지 못했습니다.' }; }
  if (!auth || !auth.ok) return P.send(res, (auth && auth.status) || 401, { ok: false, error: (auth && auth.error) || 'unauthorized' });

  const store = deps.store !== undefined ? deps.store : P.makeStore();
  if (!store) return P.send(res, 503, { ok: false, error: '개별 결제 링크 저장소가 연결되지 않았습니다.' });

  let l;
  try { l = buildLink(P.readBody(req) || {}, auth.member, Date.now()); } catch (e) { return P.send(res, 400, { ok: false, error: e.message }); }
  const ttl = l.ttlSec; delete l.ttlSec;
  try {
    await store.setJSON(P.K.link(l.token), l, ttl);
  } catch (e) { return P.send(res, 502, { ok: false, error: '링크를 저장하지 못했습니다.' }); }
  console.log('[aeomate:team:pay-link]', JSON.stringify({ by: auth.member.name, plan: l.plan, total: l.total, expiresAt: l.expiresAt }));
  return P.send(res, 200, { ok: true, url: `https://aeomate.kr/pay?t=${l.token}`, token: l.token, expiresAt: l.expiresAt, total: l.total, orderName: l.orderName });
}

module.exports = async function handler(req, res) { return handle(req, res, {}); };
module.exports.handle = handle;
module.exports.buildLink = buildLink;
module.exports.verifyTeamToken = verifyTeamToken;
