# firsteye-site — AI 에이전시 첫눈 공식 사이트

`https://firsteye.kr` 브랜드 홈페이지. 순수 HTML/CSS/JS 한 페이지 + Vercel 서버리스 함수 1개(`api/inquiry.js`)로 이루어져 있습니다. 빌드 과정이 없습니다.

## 구조

```
index.html            홈 전체 (히어로 · 왜 AI 검색 · 요금 · 사례 · 진행 순서 · FAQ · 무료 진단 폼)
assets/               사례 스크린샷, OG 이미지
favicon.svg           눈결정 심볼
robots.txt            AI 크롤러 허용 + sitemap
sitemap.xml
llms.txt              AI 검색용 요약 (AEO)
api/inquiry.js        무료 진단 신청 접수
vercel.json
```

## 디자인 기준

`첫눈-상담서류-4종.html`(상담 브로셔)과 동일한 토큰을 씁니다.

- 딥 네이비 `#1E305E`, 웜 아이보리 `#FFFCF8`, 골드 `#B08C42`, 본문 다크 `#182033`, 서브 그레이 `#5B6476`
- 폰트: Pretendard(본문) + Noto Serif KR(제목)
- 로고: 브로셔의 눈결정 SVG 심볼 + `AI 에이전시 첫눈 · FIRSTSNOW`

## 무료 진단 폼 접수

`POST /api/inquiry` (JSON) — `company`, `industry`, `phone` 필수, `plan`, `memo` 선택, `website`는 허니팟입니다.

- 접수 내역은 항상 Vercel 함수 로그에 남습니다: Vercel → `firsteye-site` → Logs → `[firsteye:inquiry]` 검색.
- 다음 두 환경변수를 프로젝트에 넣으면 같은 내용이 라임 수집 서버로도 자동 전달됩니다.
  - `AEO_COLLECT_URL` — 예: `http://158.247.226.251:8787/aeo/event` (서버 → 서버 호출)
  - `AEO_TRACK_SECRET` — 수집 서버가 요구하는 `X-AEO-Secret` 값
- 값이 없어도 폼은 오류 없이 접수 완료를 안내하며, 실패 시에는 010-4915-3066 전화·문자로 안내합니다.

## 배포

Vercel `chronit` 팀에 `Globalshorts/firsteye-site` 저장소를 Import 하면 그대로 배포됩니다. 도메인 `firsteye.kr`, `www.firsteye.kr`를 프로젝트에 연결하고 가비아 DNS에 Vercel이 안내하는 값을 넣습니다.

## 수정할 때

- 가격·구성은 `index.html`의 `#pricing` 섹션과 하단 JSON-LD(`Offer`) 두 곳이 함께 바뀌어야 합니다.
- 문의 전화번호는 폼 안내 문구, 폼 스크립트의 `TEL`, 푸터, JSON-LD 네 곳에 있습니다.
