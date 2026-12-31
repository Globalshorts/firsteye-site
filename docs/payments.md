# 결제 연동 안내 (토스페이먼츠 일반결제)

2026-12-31 추가. 이 문서와 `tests/`는 `.vercelignore`로 배포에서 빠집니다.

## 흐름
1. `/checkout` 의 결제 폼 → `POST /api/pay/order` : 서버가 가격표(`api/_lib/pay.js` 의 `CATALOG`)로 공급가·부가세·최종액을 계산하고 주문번호를 만든다. 브라우저는 금액을 보내지 않는다.
2. 토스페이먼츠 결제창(SDK v2, `payment().requestPayment`) → 성공 시 `/pay/success?paymentKey&orderId&amount`, 실패 시 `/pay/fail?code&message`.
3. `/pay/success` → `POST /api/pay/confirm` : 서버에 저장된(또는 서명으로 검증한) 주문 금액과 대조 → 토스 승인 API 호출 → 토스 응답의 금액·주문번호·상태를 다시 대조 → 확정.
4. 결제 완료 화면에서 `/onboarding`(매장 정보 입력)으로 안내.

## 공개 상품
- 라이트 첫 달: 초기 세팅비 200,000 + 월 관리비 70,000 + 부가세 27,000 = **297,000원**(부가세 포함).
- 스탠다드(462,000원)·프리미엄(869,000원)은 가격표에 있고 `public: false`. 열 때는 `public: true` 로 바꾸고 `checkout/index.html` 에 같은 금액의 결제 버튼·금액 표를 추가한다.
- 협의 금액은 사이트에 적지 않는다. 쿠폰 입력칸도 없다. 아래 개별 결제 링크로만 받는다.

## 개별 결제 링크 (`/pay?t=토큰`)
- 발급: `POST /api/pay/link`, 헤더 `X-Pay-Admin-Key`. 본문 `{ customer, phone?, plan, setupFee?, monthlyFee?, discount?, orderName?, memo?, expiresInDays? }`.
- 서버가 `공급가 = 세팅비 + 월관리비 − 할인액`, `부가세 = 공급가 × 10%`, `최종액`을 계산해 저장한다. 주소에는 토큰만 있다.
- 한 번 결제되면 `used`. 만료 기본 7일(최대 30일).
- 저장소(Upstash Redis)가 연결돼 있어야 동작한다. 연결 전에는 503 을 돌려준다.

## 팀 결제 링크 (`/team` 상단 `결제 링크` 버튼·매장 상세 `결제 링크`, 2026-12-31)
- 발급: `POST /api/team/pay-link`, 헤더 `X-Team-Token`(팀 로그인 토큰 그대로). Vercel 함수가 서울 CRM 서버 `/aeo/crm/me` 에 토큰을 물어 유효한 팀원이면 `api/pay/link.js` 의 `build()` 로 링크를 만들어 Upstash Redis 에 저장한다. 토큰이 없거나 틀리면 401.
- 본문 `{ company, phone, product: "light"|"standard"|"premium"|"custom", amount, expiresDays? }` — `amount` 는 부가세 포함 원 단위 정수(1,000원 이상, 1억 이하). 공급가 = amount ÷ 1.1(반올림), 부가세 = amount − 공급가, `totalOnly: true` 로 저장되고 `/pay?t=…` 는 '상품 금액/부가세'로 보여 준다. `PAY_ADMIN_KEY` 는 쓰지 않는다.
- 만료 기본 7일(1~30일). 팀원 한 명이 만든 링크의 사용 로그·결제 확인은 기존 개별 결제 링크와 같다.

## 결제 → 서울 CRM(고객 관리 6테이블) 자동 반영 (2026-12-31)
- 토스 승인·대조(confirm ④)가 끝나면 `api/_lib/crm-sync.js` 의 `syncPayment(paid)` 가
  `POST <AEO_COLLECT_URL의 origin>/aeo/crm/billing/paid` 로 결제 1건을 보낸다(헤더 `X-AEO-Secret`, 8초 타임아웃).
  서울 서버(`CrmApi.billing_paid` → `MemoryStore.crm_record_payment`)가 `stores`(매장)를 찾거나 만들고,
  `clients`(계약)를 만들거나 갱신하며 **다음 결제일 = 승인일 + 1개월**(말일 보정), `assets` 빈 줄, 시작 `tasks` 3개,
  `crm_logs` 결제 한 줄을 채운다. 같은 `orderId` 는 한 번만 센다(멱등).
- 실패해도 결제 승인 응답은 그대로 200 — 주문에 `crmSync: 'failed'` 를 남기고 성공 페이지 새로고침(confirm 재호출) 때
  `crmSync !== 'ok'` 이면 다시 시도한다. `AEO_COLLECT_URL`·`AEO_TRACK_SECRET` 이 없으면 조용히 건너뛴다(skipped).
- 주문에 함께 저장되는 값: 정가주문 `setupFee`·`monthlyFee`·`product`, 개별/팀 결제 링크 `setupFee`·`monthlyFee`·`discount`·`totalOnly`.
  팀 결제 링크(`totalOnly: true`)는 세팅비·월 관리비 구분을 모르므로 `memo: "총액 결제(세팅비·월 관리비 구분 미입력)"`, `monthly_fee: 0` 으로 남긴다.
- `billing/paid` 는 `api/crm.js` 공개 프록시 허용 목록(SUB)에 없다 — Vercel 함수에서 서울 서버로만 닿는다.
- 스키마·라임 읽기/쓰기 경로 전체: ai-ceo 저장소 `docs/crm-db.md`.

## 환경변수 (Vercel > firsteye-site > Settings > Environment Variables)
| 이름 | 용도 |
|---|---|
| `TOSS_CLIENT_KEY` | 일반결제 MID 의 API 개별 연동 **클라이언트 키** (`test_ck_…` / `live_ck_…`) |
| `TOSS_SECRET_KEY` | 일반결제 MID 의 API 개별 연동 **시크릿 키** (`test_sk_…` / `live_sk_…`) |
| `PAY_ADMIN_KEY` | 개별 결제 링크 발급용 관리자 키(16자 이상 무작위 값) |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis(Vercel 연동 시 자동 입력). `UPSTASH_REDIS_REST_URL`·`_TOKEN` 이름도 읽는다 |
| `PAY_ORDER_SECRET` (선택) | 주문번호 서명 키. 없으면 `TOSS_SECRET_KEY` 에서 파생한다 |

- 키 두 개가 없으면 결제 버튼은 "온라인 결제를 준비 중" 안내를 띄우고 결제창을 열지 않는다.
- **MID 주의**: 여기에는 일반결제 MID 의 키만 넣는다. 빌링(자동결제) MID `bill_chronl359` 의 키는 이 코드에서 쓰지 않는다. 빌링 키를 넣으면 일반결제 승인이 실패한다. 월 관리비 정기결제를 붙일 때는 별도 환경변수(예: `TOSS_BILLING_SECRET_KEY`)로 분리한다.
- 결제위젯(주문서형·결제창형, `test_gck_…`) 키가 아니라 **API 개별 연동 키**다.

## 월 관리비
첫 달 결제와 분리한다. 지금은 매달 개별 결제 링크(`plan: "custom"`, `setupFee: 0`, `monthlyFee: …`)로 받을 수 있고, 빌링키 정기결제는 아직 구현하지 않았다.

## 누가 결제했는지 확인하는 곳
- 토스페이먼츠 상점관리자(주문번호·구매자명·연락처).
- Vercel 함수 로그의 `[aeomate:pay:order]`, `[aeomate:pay:paid]`.
- 저장소 연결 시 `pay:order:{주문번호}`.

## 테스트
`node --test tests/*.test.js`
