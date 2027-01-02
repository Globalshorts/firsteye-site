# firsteye-site — 에오메이트(AEOMATE) 공식 사이트

`https://aeomate.kr` 브랜드 홈페이지. 순수 HTML/CSS/JS 한 페이지 + Vercel 서버리스 함수 1개(`api/inquiry.js`)로 이루어져 있습니다. 빌드 과정이 없습니다.

## 구조

```
index.html            홈 전체 (히어로 · 왜 AI 검색 · 요금 · 사례 · 진행 순서 · FAQ · 무료 진단 폼)
terms.html            서비스 이용약관 (계약 성립·요금·제공 기간·자료 책임·해지·면책)
privacy.html          개인정보처리방침 (수집 항목·목적·보유 기간·위탁·보호책임자)
refund.html           환불·해지·청약철회 정책 (PG 심사 대응 — 초기 세팅비/월 관리비 기준, 카드 취소 3~5영업일)
team/                 팀 전용 미니 CRM (/team) — 영업 DB (filters.js: 지역 시/도>시/군/구·통합 업종 규칙)
r/                    원장님께 보내는 AI 무료 진단표 (/r/?id=…, noindex)
assets/               사례 스크린샷, OG 공유 이미지(og-aeomate-burnt-2x1.png · 1200×600 카카오 2:1 · 원본 og.html — 번트 오렌지 #C84323 단색 플랫. 옛 1200×630 og-aeomate-burnt.png·og-aeomate.png 는 캐시 링크 보호로 유지)
favicon-burnt.svg     브랜드 심볼(am 모노그램 · 번트 오렌지 #C84323 · 아이보리 #F7F3EA 라운드 타일, 2026-12-31~). favicon.svg 는 옛 네이비 판(구조화 데이터 호환용으로 남김)
robots.txt            AI 크롤러 허용 + sitemap, /team·/api 는 Disallow
sitemap.xml
llms.txt              AI 검색용 요약 (AEO)
api/inquiry.js        무료 진단 신청 접수
api/crm.js            /team → 서울 라임 서버(/aeo/crm) 프록시
api/lime-task.js      레몬(피클 AI 비서) → 서울 라임 서버(/aeo/lime/task) 지시서 직송 프록시
tests/                api/lime-task.js 계약·/team 지역·업종 필터 규칙 테스트 (`node --test tests/*.test.js`)
vercel.json
```

## 사업자 정보 (전 페이지 푸터 공통)

상호 `에오메이트` · 대표 최승호 · 사업자등록번호 `277-20-02625` · 통신판매업 신고 `제 2026-대전서구-0996호`
· 주소 `대전광역시 서구 가장로 107, 205동 101호` · 010-4915-3066 · pv2066pv@gmail.com · 개인정보보호책임자 최승호.
사업자 정보를 바꿀 때는 `index.html` 푸터와 `terms.html` · `privacy.html` · `refund.html` 푸터를 함께 고친다.

## 팀 미니 CRM (`/team`)
승호·종혁·혜민이 밖에서 폰으로 쓰는 영업 DB. 누가 접촉했고 상담이 어디까지 갔는지, 왜 안 했는지(거절·보류 사유)를 남긴다.

- **로그인**: `Access` 화면에서 **코드(PIN) 하나만** 넣으면 누구인지 자동으로 판별된다(숫자 4~8자리). 코드는 라임 서버 DB 에 PBKDF2 해시로만 저장되고 이 저장소 코드에는 없다. 세션 토큰은 30일, 로그인 실패는 IP 당 10분 10회까지.
- **권한**: `admin`(최승호)은 업체 삭제·담당자 임의 배정·팀원 추가/재활성/PIN 변경, `member`(오혜민·노종혁·장대한)는 조회·등록·미접촉 업체 선점·본인 담당 기록. 서버가 403 으로 한 번 더 막는다.
- **상태**: `미접촉` · **`진단 예정`**(연락처만 받고 진단 전달 전) · `진단전달` · `상담예약` · `계약` · `거절`. 서버(`src/ai_ceo/crm.py` `STATUSES`)가 기준이고 화면은 `/meta` 로 받는다.
- **화면**: 상단에 검색·상태 칩·담당자/지역/업종/정렬 드롭다운(모두 받아 둔 목록을 메모리에서 즉시 필터, 서버 요청 없음). **정렬 `연락일순`** 은 다음 연락일이 있는 업체를 빠른 날짜부터 위에, 없는 업체를 아래에 둔다(카드에 `다음 연락 12/26`, 지난 날짜는 빨간 `지남`). **지역 드롭다운은 시·구로 묶는다** — `대전 서구`·`대전 서구 탄방동`·`대전 서구 둔산동`은 `대전 서구` 하나로 보이고, 고르면 하위 동까지 함께 걸린다(`regionGroup()`, 서버 `crm.region_group()` 과 같은 규칙). **업종 필터는 2027-01-02 승호 지시로 병원·의료(치과·한의원·약국·동물병원 포함)와 노무·세무·회계·법무를 뺐다** — DB(`stores`)에서 지우고, `TeamFilters.CATEGORY_ORDER` 에서 두 묶음(`병원·의원`·`전문직(노무·세무·법무)`)을 없앴다. `EXCLUDED_KINDS` 가 그 뒤에 남은 리드(접촉 이력이 있어 보류한 것)의 업종을 어떤 묶음·세부 버튼에도 안 띄운다(그 리드는 ‘업종 전체’·지역·검색에는 그대로 보인다). 좁은 화면에서 필터 줄을 한 줄로 두려고 `+ 새 업체` 글자 버튼은 숨기고 오른쪽 아래 + 버튼을 쓴다. 카드 탭 → 하단 시트에서 상태·담당자를 바로 바꾸고(누르면 즉시 반영 후 서버 저장, 실패 시 원복) **상담 내용·거절 사유·다음 연락일**을 남긴다. 같은 시트에서 **전화번호·영업시간·업체 메모**도 바로 고친다(Enter/blur/저장). 영업시간(`hours`, 자유 입력 `09:00~21:00`·`월-토 10:00~20:00`)은 카드에 `⏰ 09:00~21:00` 작은 뱃지로 붙고, 없으면 표시하지 않는다.
- **AI 무료 진단표(2026-12-18)**: 업체 상세의 `🔍 AI 진단표 만들기`(있으면 `📄 AI 진단표 보기`), 상단 `+ 즉석 AI 진단`(상호·동네·업종 3칸). 동네·업종은 지역·업종·메모에서 미리 채우고 고칠 수 있다(동네 추출 규칙은 `team/note.js` `TeamNote.dongFromNote`·`neighborhoodFrom` — '물으면' 같은 `~으면/라면/다면/이면/거면/자면/냐면` 어미·활용형은 `~면` 행정구역으로 읽지 않는다, 2027-01-02b). 서버(`ai-ceo` `crm_audit.py`)가 ChatGPT·Gemini·Perplexity에 질문 2개(`{동네} {업종} 추천해줘`, `{상호} 어떤 곳이야?`)만 물어보고, 결과·카톡 멘트·공유 링크를 만든다. **진단표 모달(2027-01-03)**: 옛 `전화할 때 그대로 읽는 카드`는 뺐고, `🖼️ 이미지로 저장` 버튼을 넣었다 — `team/audit-image.js`가 순수 Canvas 2D(외부 CDN 없음)로 1000px 폭 세로 PNG 카드(번트 오렌지·아이보리·Pretendard, 상호·동네·업종·측정일·질문별 O/X·대신 추천된 곳·AI가 모르는 정보·한 줄 요약)를 그려 `toBlob` → 공유 시트(`navigator.canShare`) → 다운로드 → iOS/인앱은 `길게 눌러 사진에 저장` 미리보기 순으로 저장한다. 카톡 멘트도 같은 모듈의 `buildFriendlyKakaoCopy(a)`가 `a`(team_view)로 친근하고 짧게(5줄 이하, 인사·한 줄 사실·링크) 다시 조립하고 링크가 없으면 서버 `kakao_copy`로 폴백한다(서버 스키마 변경 없음). **같은 업체는 저장된 결과를 바로 돌려주고(추가 비용 없음), 다시 측정은 24시간 뒤부터**, 하루 상한도 서버가 막는다. 원장님 공개 진단표는 `r/index.html`(`/r/?id=<공유키>`, noindex) — 번호가 아니라 추측할 수 없는 공유 키라 다른 업체 진단표를 열어 볼 수 없고, 담당자·메모는 나가지 않는다.
- **PWA**: 홈 화면에 추가하면 앱처럼 전체 화면. `team/manifest.webmanifest` + 아이콘(`team/icon-192-burnt.png`·`icon-512-burnt.png`·`icon-maskable-512-burnt.png`·`apple-touch-icon-burnt.png` — 번트 오렌지 #C84323 `am` 모노그램·아이보리 #F7F3EA, theme #C84323).
- **검색엔진 차단**: `robots.txt` Disallow, `noindex` 메타, `X-Robots-Tag` 헤더.

환경변수(Vercel `firsteye-site`, Production):

- `AEO_COLLECT_URL` — 예: `http://158.247.226.251:8787/aeo/collect` (같은 서버의 `/aeo/crm/*` 로 넘긴다)
- `AEO_TRACK_SECRET` — 서울 서버 `/opt/ai-ceo/.env` 와 같은 값(`X-AEO-Secret`)
- 진단: `GET /api/crm?diag=1` → `{"ok":true,"collect":true,"secret":true}`


## 에오메이트 지시서 직송 (`/api/lime-task`, 2026-12-20)
레몬(승호 님의 피클 AI 비서)이 매일 뽑은 세바음 사이트 개선 지시서를 서울 라임 서버로 바로 보내는 내부 통로입니다. 공개 페이지·약관·개인정보처리방침과는 무관하고, `/api/(.*)` 의 `X-Robots-Tag: noindex` 와 `robots.txt` Disallow `/api/` 가 그대로 걸립니다.

- `POST /api/lime-task` — 헤더 `X-Lime-Key`(Vercel 환경변수 `LIME_TASK_KEY` 와 상수시간 비교), 본문 JSON `{ site, title, instruction, mode, ref }`.
  - `title`·`mode`(`auto` | `approve`)·`instruction`(마크다운, 32KB 이하) 필수, `site` 기본 `sebaeum.com`, `ref` 선택(멱등 키).
  - Vercel 함수가 `AEO_COLLECT_URL` 의 origin + `/aeo/lime/task` 로 `X-AEO-Secret` 을 붙여 넘기고, 서울 서버의 상태코드·JSON 을 그대로 돌려줍니다(8초 타임아웃, 실패 시 502).
  - 본문 64KB 상한(413), IP 당 분당 60회(429), `LIME_TASK_KEY` 미설정 시 503.
- 환경변수(Vercel `firsteye-site`, Production): `LIME_TASK_KEY` 새로 등록(값은 `vault` 의 `LIME_TASK_KEY` 에서 붙여넣기). `AEO_COLLECT_URL`·`AEO_TRACK_SECRET` 은 기존 값 그대로 씁니다.
- 승인 기준·서울 서버 수신부·배포 절차 전체: ai-ceo 저장소 `docs/lime-task-endpoint.md`.


## 디자인 기준

상담 브로셔와 동일한 디자인 토큰을 씁니다.

- 번트 오렌지 `#C84323`, 웜 아이보리 `#F7F3EA`, 딥 에스프레소 `#2B1812`, 본문 다크 `#1F1916`, 서브 `#63574F` (2026-12-31 네이비+골드에서 전환)
- 폰트: Pretendard 1종(본문·숫자·제목 모두 — 제목 700·자간 -0.03em, 당근 SEED 스타일 · 2027-01-02d Paperlogy 제거)
- 로고: `am` 세리프 합자 모노그램(`assets/aeomate-logo-burnt.svg` 번트 오렌지 · `assets/aeomate-logo-ivory.svg` 아이보리 · `favicon-burnt.svg` · `assets/apple-touch-icon-burnt.png`) + `AI 검색 노출` · `에오메이트` (헤더 lockup에는 영문 AEOMATE 표기 없음). `/assets` 는 1년 immutable 캐시라 고칠 때마다 새 파일명으로 올렸다(`site.20261231c.css` → `site.20261231d.css` → `site.20270102a.css` · `site.20270102a.js`). 지금 공개 HTML 은 `site.20270102d.css`·`site.20270102b.js`를 참조하고, 옛 파일은 캐시 호환용으로 남겨 둔다(2027-01-02d: 제목까지 Pretendard 1종으로 통일(당근 SEED 스타일 — 제목 700·자간 -.03em, Paperlogy·@font-face 제거, /team 도 Pretendard 웹폰트 로드) · 2027-01-02c: 제목 글꼴을 명조에서 Paperlogy(눈누 배포 600·700 두 굵기, font-display:swap)로, 본문·숫자·버튼·작은 번호는 Pretendard 로 통일 — 자체 CSS 페이지 포함 · 2027-01-02b: 모바일 스태킹에서 sticky·동적 뷰포트 단위 제거(정적 음수 마진 겹침) + 데스크톱만 짧은 시트 sticky · 2027-01-02a: 푸터 스태킹 제외 + 업종 예시에서 병원·의료·노무·세무·회계·법무 제외)

## 홈 섹션 스태킹 시트(2027-01-02b)

- 홈 `index.html`의 `main > section.sheet` 7장(히어로 아이보리 → 번트 오렌지 띠 → 화이트 → 샌드 → 딥 에스프레소 → 화이트 → 아이보리)만 둥근 상단 모서리(모바일 28px·데스크톱 36px)·하이라이트 보더·위쪽 그림자(`0 -20px 44px -18px rgba(43,24,18,.16)`)를 가지며 다음 시트 아래로 한 겹씩 겹쳐 쌓인다. `<footer>` 는 `sheet` 가 아니라 보통 문서 흐름의 하단 푸터다(둥근 모서리·그림자·음수 마진 없음).
- **2027-01-02b — iOS Safari 실기기 떨림 제거**: iOS WebKit 은 다음 카드가 `position:sticky` 카드를 덮을 때 이전 카드를 부르르 떨리게 한다(`dvh`/`svh` 같은 동적 뷰포트 단위나 음수 `top` 이 있으면 특히 심함). 그래서
  - **모바일(≤768px)**: `section.sheet` 에 `sticky` 를 아예 쓰지 않는다. `position:relative` + 정적 음수 마진(`section.sheet + section.sheet{margin-top:-18px}`) 겹침 + `z-index` 오름차순(1→7)뿐 — 스크롤 중 다시 그릴 레이어가 없어 1px도 떨리지 않는다. 겹침 18px 만큼 번트 오렌지 띠(`.sheet-brand ul`)의 아래 여백을 40px 로 보충한다.
  - **데스크톱(>768px, 마우스 `hover:hover`·`pointer:fine`)**: 한 화면에 다 들어오는 **짧은 시트에만** JS 가 `.sheet-fit` 을 붙이고, 그 시트만 고정 상수 `top: var(--header-h)`(실측 헤더 높이)로 `sticky` 가 된다. 긴 시트까지 `sticky` 로 붙이면 아래쪽이 화면 밖에 가려지므로 붙이지 않는다. `dvh`·`svh`·음수 `top`·스크롤 중 JS 재계산은 어디에도 없다.
- `site.20270102b.js`는 `html.js-stack`을 붙이고 헤더 `--header-h`·모바일 하단바 `--bar-h` 높이와 '한 화면에 들어오는 짧은 시트' 여부(`.sheet-fit`)만 실측한다(스크롤·리사이즈 리스너 없음, `ResizeObserver`·`fonts.ready`·`aeomate:layout` 때만 다시 봄).
- 모바일(≤760px) 헤더·하단 바는 `backdrop-filter` blur 대신 같은 색 불투명 배경을 쓴다. 스크롤 진행도(`--stack-p`)·`transform: scale`·`will-change`·어둠 오버레이·뷰포트 높이 스페이서는 없다.
- 안전장치: JS가 없거나 오류면 `html.js-stack`이 없어 보통 흐름대로 전부 보인다. `overflow:hidden` 대신 `overflow-x:clip`을 쓴다. 홈의 `#top` 앵커는 body 맨 위 `<span id="top">` 이다.
- 홈에 `data-count`는 한 개도 없다 — 가격과 작은 숫자는 정적 텍스트. 카운트업 엔진은 `site.20270102b.js`에 남아 있어 검증된 중요 수치에 `data-count`만 붙이면 바로 돈다.

## 무료 진단 폼 접수

`POST /api/inquiry` (JSON) — `company`, `industry`, `phone` 필수, `plan`, `memo` 선택, `website`는 허니팟입니다.

- 접수 내역은 항상 Vercel 함수 로그에 남습니다: Vercel → `firsteye-site` → Logs → `[aeomate:inquiry]` 검색.
- 다음 두 환경변수를 프로젝트에 넣으면 같은 내용이 라임 수집 서버로도 자동 전달됩니다.
  - `AEO_COLLECT_URL` — 예: `http://158.247.226.251:8787/aeo/event` (서버 → 서버 호출)
  - `AEO_TRACK_SECRET` — 수집 서버가 요구하는 `X-AEO-Secret` 값
- 값이 없어도 폼은 오류 없이 접수 완료를 안내하며, 실패 시에는 010-4915-3066 전화·문자로 안내합니다.

## 배포

Vercel `chronit` 팀에 `Globalshorts/firsteye-site` 저장소를 Import 하면 그대로 배포됩니다. 도메인 `aeomate.kr`, `www.aeomate.kr`를 프로젝트에 연결하고 가비아 DNS에 Vercel이 안내하는 값을 넣습니다.

## 수정할 때

- 가격·구성은 `index.html`의 `#pricing` 섹션과 하단 JSON-LD(`Offer`) 두 곳이 함께 바뀌어야 합니다.
- 문의 전화번호는 폼 안내 문구, 폼 스크립트의 `TEL`, 푸터, JSON-LD 네 곳에 있습니다.
