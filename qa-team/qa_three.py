#!/usr/bin/env python3
"""`/team` 3가지 개선 라이브 검증(2026-12-17) — 진단 예정 · 연락일순 · 지역 시·구 묶음.

실제 라이브 https://firsteye.kr/team 에 PIN 4915 로 로그인해 데스크톱(1280)·모바일(375·360) 두 뷰로 확인한다.
실데이터를 건드리지 않도록 임시 업체 하나를 API 로 만들고, 끝나면 지운다.

스크린샷: shots/team-*.png
"""
import asyncio
import json
import urllib.request

from playwright.async_api import async_playwright

URL = "https://firsteye.kr/team"
OUT = "/workspace/work/firsteye-site/shots"
PIN = "4915"
TEMP_NAME = "테스트업체(자동삭제)"


def api(path, method="GET", body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"https://firsteye.kr/api/crm?p={path}", data=data, method=method,
                                 headers={"Content-Type": "application/json",
                                          **({"X-Team-Token": token} if token else {})})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read())


async def login(pg):
    await pg.goto(URL, wait_until="domcontentloaded")
    await pg.wait_for_selector("#pin")
    await pg.fill("#pin", PIN)
    await pg.click("#loginBtn")
    await pg.wait_for_selector("#app:not([hidden])")
    await pg.wait_for_selector(".card", timeout=15000)
    await pg.wait_for_timeout(700)


async def cards(pg):
    n = await pg.locator(".card").count()
    return [await pg.locator(".card h3").nth(i).inner_text() for i in range(n)]


async def badges(pg):
    n = await pg.locator(".card .badge").count()
    return [await pg.locator(".card .badge").nth(i).inner_text() for i in range(n)]


async def nextlines(pg):
    n = await pg.locator(".card").count()
    out = []
    for i in range(n):
        el = pg.locator(".card").nth(i).locator(".nextline")
        out.append((await el.inner_text()) if await el.count() else "")
    return out


async def main():
    tok = api("login", "POST", {"pin": PIN})["token"]
    print("· 로그인 OK (admin)")
    made = api("leads", "POST", {"name": TEMP_NAME, "phone": "042-000-9099", "region": "대전 유성구 봉명동",
                                 "category": "테스트", "status": "미접촉", "note": "정렬·상태 확인용 — 곧 삭제"},
               token=tok)["lead"]
    lid = made["id"]
    api(f"leads/{lid}/logs", "POST",
        {"action_type": "전화", "content": "정렬 확인용 임시 기록", "next_action_at": "2026-12-19"}, token=tok)
    print(f"· 임시 업체 생성 id={lid} (다음 연락 2026-12-19)")

    results = []
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch()

            # ================= 데스크톱 =================
            ctx = await b.new_context(viewport={"width": 1280, "height": 900}, locale="ko-KR")
            pg = await ctx.new_page()
            errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            await login(pg)

            regions = await pg.evaluate("() => Array.from(document.getElementById('regionFilter').options).map(o=>o.textContent)")
            cats = await pg.evaluate("() => Array.from(document.getElementById('categoryFilter').options).map(o=>o.textContent)")
            sorts = await pg.evaluate("() => Array.from(document.getElementById('sortFilter').options).map(o=>o.textContent)")
            stat = await pg.evaluate("() => Array.from(document.querySelectorAll('#statusChips .chip')).map(o=>o.textContent)")
            print("· 지역 옵션:", regions)
            print("· 업종 옵션:", cats)
            print("· 정렬 옵션:", sorts)
            print("· 상태 칩:", stat)
            results.append(("지역 옵션 중복 없음", not any(r.endswith("동") for r in regions)))
            results.append(("지역 옵션에 시·구", "대전 서구" in regions and "대전 동구" in regions and "청주시 서원구" in regions))
            results.append(("상태 칩에 진단 예정", "진단 예정" in stat))
            results.append(("정렬 옵션", sorts == ["최근순", "연락일순"]))
            await pg.screenshot(path=f"{OUT}/team-d1-desktop-list.png")

            # 지역 필터 — 대전 서구 하나로 6곳(탄방동·둔산동 포함)
            await pg.select_option("#regionFilter", "대전 서구")
            await pg.wait_for_timeout(200)
            west = await cards(pg)
            print(f"· 지역 '대전 서구' → {len(west)}곳: {west}")
            results.append(("대전 서구 묶음 6곳", len(west) == 6))
            await pg.screenshot(path=f"{OUT}/team-d2-desktop-region.png")
            await pg.select_option("#regionFilter", "")
            await pg.wait_for_timeout(150)

            # 연락일순
            await pg.select_option("#sortFilter", "next")
            await pg.wait_for_timeout(250)
            order = await cards(pg)
            nx = await nextlines(pg)
            print("· 연락일순:", list(zip(order, nx)))
            results.append(("연락일 있는 업체가 위", order[0] == TEMP_NAME and order[1] == "궁극의사고학원"))
            results.append(("연락일 없는 업체는 맨 아래", nx[-1] == ""))
            await pg.screenshot(path=f"{OUT}/team-d3-desktop-next-sort.png")
            await pg.select_option("#sortFilter", "")
            await pg.wait_for_timeout(150)

            # 진단 예정 — 임시 업체 상태 바꾸고 새로고침해도 유지
            await pg.fill("#q", TEMP_NAME)
            await pg.wait_for_timeout(200)
            await pg.click(".card")
            await pg.wait_for_selector("#sheet.open")
            await pg.wait_for_timeout(700)
            await pg.click('#statusBtns [data-st="진단 예정"]')
            await pg.wait_for_timeout(800)
            print("· 상태 클릭 후 배지:", await badges(pg))
            await pg.screenshot(path=f"{OUT}/team-d5-desktop-status-planned.png")
            await pg.click("#sheetClose")
            await pg.wait_for_timeout(400)
            await pg.reload(wait_until="domcontentloaded")
            await pg.wait_for_selector("#app:not([hidden])", timeout=15000)
            await pg.wait_for_selector(".card", timeout=15000)
            await pg.fill("#q", TEMP_NAME)
            await pg.wait_for_timeout(600)
            after_reload = await badges(pg)
            print("· 새로고침 후 배지:", after_reload)
            results.append(("진단 예정이 새로고침에도 유지", after_reload == ["진단 예정"]))
            await pg.screenshot(path=f"{OUT}/team-d6-desktop-after-reload.png")
            server_status = api(f"leads/{lid}", token=tok)["lead"]["status"]
            print("· 서버 상태:", server_status)
            results.append(("서버에도 진단 예정", server_status == "진단 예정"))
            print("· pageerror:", errs)
            results.append(("JS 오류 없음", not errs))
            await ctx.close()

            # ================= 모바일 375 =================
            for label, width in (("m", 375), ("s", 360)):
                ctx = await b.new_context(viewport={"width": width, "height": 812}, device_scale_factor=2,
                                          locale="ko-KR", is_mobile=True, has_touch=True)
                pg = await ctx.new_page()
                await login(pg)
                geo = await pg.evaluate("""() => {
                  const r = (id) => { const e=document.getElementById(id);
                    if(!e || !e.offsetParent) return null; const b=e.getBoundingClientRect();
                    return {y:Math.round(b.y), w:Math.round(b.width), x:Math.round(b.x)}; };
                  return {owner:r('ownerFilter'), region:r('regionFilter'), cat:r('categoryFilter'),
                          sort:r('sortFilter'), newBtn:r('newBtn'), fab:r('fabNew'),
                          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth};
                }""")
                same_row = geo["owner"] and geo["region"] and geo["cat"] and geo["sort"] \
                    and geo["owner"]["y"] == geo["region"]["y"] == geo["cat"]["y"] == geo["sort"]["y"]
                print(f"· [{width}px] 필터 줄 같은 줄={same_row} / 폭 owner={geo['owner']['w']} region={geo['region']['w']} "
                      f"cat={geo['cat']['w']} sort={geo['sort']['w']} / 새업체버튼={geo['newBtn']} / +버튼={geo['fab']} / 가로넘침={geo['overflow']}")
                results.append((f"{width}px 필터 한 줄", bool(same_row)))
                results.append((f"{width}px 가로넘침 없음", geo["overflow"] <= 0))
                results.append((f"{width}px + 버튼 있음", geo["fab"] is not None))
                await pg.screenshot(path=f"{OUT}/team-{label}1-filters.png")

                labels = await pg.evaluate("() => Array.from(document.querySelectorAll('.subbar select')).map(s=>({id:s.id,text:s.options[s.selectedIndex].text}))")
                print(f"· [{width}px] 셀렉트 표시:", labels)

                await pg.select_option("#regionFilter", "대전 서구")
                await pg.wait_for_timeout(250)
                west = await cards(pg)
                print(f"· [{width}px] 지역 '대전 서구' → {len(west)}곳")
                results.append((f"{width}px 지역 필터 6곳", len(west) == 6))
                await pg.screenshot(path=f"{OUT}/team-{label}2-region.png")

                await pg.select_option("#regionFilter", "")
                await pg.select_option("#sortFilter", "next")
                await pg.wait_for_timeout(250)
                order = await cards(pg)
                nx = await nextlines(pg)
                print(f"· [{width}px] 연락일순:", list(zip(order, nx))[:3])
                results.append((f"{width}px 연락일순", order[0] == TEMP_NAME))
                await pg.screenshot(path=f"{OUT}/team-{label}3-next-sort.png")

                await pg.click(".card")
                await pg.wait_for_selector("#sheet.open")
                await pg.wait_for_timeout(700)
                await pg.screenshot(path=f"{OUT}/team-{label}4-status-sheet.png")
                await pg.click("#sheetClose")
                await ctx.close()
            await b.close()
    finally:
        api(f"leads/{lid}", "DELETE", token=tok)
        api("logout", "POST", token=tok)
        left = api("leads", token=tok) if False else None
        print(f"· 정리: 임시 업체 {lid} 삭제")

    print("\n== 결과")
    for name, ok in results:
        print(("  OK  " if ok else "  FAIL") + "  " + name)
    print("총", sum(1 for _, ok in results if ok), "/", len(results))


asyncio.run(main())
