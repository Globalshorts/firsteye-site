#!/usr/bin/env python3
"""`/team` 반응 속도 검증 — 0ms 체감(로컬 필터링·낙관적 UI·탭 지연 제거).

1) 검색·상태 칩·담당자 필터가 서버 요청 없이 즉시 걸러지는지(네트워크 0회)
2) 상태 변경 클릭 시 서버 응답을 1.5초 지연시켜도 UI 가 먼저 바뀌는지
3) 터치 목록에 touch-action: manipulation 이 걸려 있는지
"""
import asyncio
import os
import json
import urllib.request

from playwright.async_api import async_playwright

URL = "https://firsteye.kr/team"
OUT = "/workspace/work/firsteye-site/qa-team"
# 팀 코드는 저장소에 남기지 않는다 — 실행할 때 TEAM_PIN 환경변수로 넣는다
PIN = os.environ.get("TEAM_PIN", "")
if not PIN:
    raise SystemExit("TEAM_PIN 환경변수에 /team Access Code 를 넣어 주세요")


def api(path, method="GET", body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(f"https://firsteye.kr/api/crm?p={path}", data=data, method=method,
                               headers={"Content-Type": "application/json", **({"X-Team-Token": token} if token else {})})
    with urllib.request.urlopen(r, timeout=20) as resp:
        return json.loads(resp.read())


async def main():
    tok = api("login", "POST", {"pin": PIN})["token"]
    # 낙관적 UI 검증용 업체 하나(끝나고 삭제)
    lead = api("leads", "POST", {"name": "속도테스트업체", "phone": "042-777-0002", "region": "대전 서구 속도"}, token=tok)["lead"]
    lead_id = lead["id"]
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch()
            ctx = await b.new_context(viewport={"width": 375, "height": 812}, locale="ko-KR",
                                      is_mobile=True, has_touch=True)
            pg = await ctx.new_page()
            list_calls = {"n": 0}
            pg.on("request", lambda r: list_calls.__setitem__("n", list_calls["n"] + 1)
                  if "/api/crm?p=leads" in r.url and r.method == "GET" else None)
            pg.on("pageerror", lambda e: print("pageerror:", e))

            await pg.goto(URL, wait_until="domcontentloaded")
            await pg.wait_for_selector("#pin")
            await pg.fill("#pin", PIN)
            await pg.click("#loginBtn")
            await pg.wait_for_selector("#app:not([hidden])")
            await pg.wait_for_selector(".card", timeout=10000)  # 콜드 스타트 대비
            await pg.wait_for_timeout(400)
            base_calls = list_calls["n"]
            total = await pg.locator(".card").count()

            # 1) 검색 — 입력 즉시 필터, 네트워크 0회
            t0 = await pg.evaluate("()=>performance.now()")
            await pg.fill("#q", "김세종")
            await pg.wait_for_timeout(150)
            cards = await pg.locator(".card").count()
            names = [await pg.locator(".card h3").nth(i).inner_text() for i in range(cards)]
            print(f"· 검색 '김세종' → {cards}개 {names} · 목록요청 증가 {list_calls['n'] - base_calls}회")

            # 2) 상태 칩 — 즉시
            await pg.fill("#q", "")
            await pg.wait_for_timeout(100)
            await pg.click('.chip[data-v="계약"]')
            await pg.wait_for_timeout(80)
            cards = await pg.locator(".card").count()
            names = [await pg.locator(".card h3").nth(i).inner_text() for i in range(cards)]
            print(f"· 상태칩 '계약' → {cards}개 {names} · 목록요청 증가 {list_calls['n'] - base_calls}회")
            await pg.click('.chip[data-v=""]')
            await pg.wait_for_timeout(80)

            # 3) 담당자 필터 — 즉시
            await pg.select_option("#ownerFilter", "__none")
            await pg.wait_for_timeout(80)
            cards = await pg.locator(".card").count()
            print(f"· 담당자 '담당 없음' → {cards}개 · 목록요청 증가 {list_calls['n'] - base_calls}회 (전체 {total}개 중)")
            await pg.select_option("#ownerFilter", "")
            await pg.wait_for_timeout(80)

            # 4) 낙관적 상태 변경 — 서버 응답 1.5초 지연
            async def slow(route):
                if route.request.method != "PATCH":   # 상세 조회(GET)는 그대로 통과
                    await route.continue_(); return
                await pg.wait_for_timeout(1500)
                await route.continue_()
            await pg.route("**/api/crm?*", slow)
            await pg.fill("#q", "속도테스트")
            await pg.wait_for_timeout(120)
            await pg.click(".card")
            await pg.wait_for_selector("#sheet.open")
            await pg.wait_for_timeout(1200)   # 상세(로그) 먼저 받아 두고
            start = await pg.evaluate("()=>performance.now()")
            await pg.click('#statusBtns [data-st="상담예약"]')
            # 응답 전(즉시) 상태 확인
            await pg.wait_for_timeout(120)
            pressed = await pg.get_attribute('#statusBtns [data-st="상담예약"]', "aria-pressed")
            elapsed = await pg.evaluate("()=>performance.now()") - start
            print(f"· 상태 변경 클릭 → {round(elapsed)}ms 만에 aria-pressed={pressed} (서버 응답은 1.5초 지연 중)")
            await pg.wait_for_timeout(2000)
            after = api(f"leads/{lead_id}", token=tok)["lead"]["status"]
            print(f"· 서버 최종 상태 = {after}")
            await pg.screenshot(path=f"{OUT}/s1-optimistic.png")
            await pg.unroute("**/api/crm?*")

            # 5) CSS: 탭 지연 제거·눌림 피드백
            css = await pg.evaluate("""() => {
              const btn = document.querySelector('.chip');
              const card = document.querySelector('.card');
              return {
                btnTouch: getComputedStyle(btn).touchAction,
                cardTouch: getComputedStyle(card).touchAction,
                btnTransition: getComputedStyle(btn).transitionProperty,
                linkTouch: getComputedStyle(document.querySelector('.tel')).touchAction,
              };
            }""")
            print("· CSS " + json.dumps(css, ensure_ascii=False))
            await b.close()
    finally:
        api(f"leads/{lead_id}", "DELETE", token=tok)
        api("logout", "POST", token=tok)
        print("· 정리: 속도테스트업체 삭제")


asyncio.run(main())
