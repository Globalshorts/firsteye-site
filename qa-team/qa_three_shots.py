#!/usr/bin/env python3
"""`/team` 최종 상태 스크린샷(2026-12-17) — 테스트 데이터 없이 실제 영업 DB 그대로.

데스크톱 1280·모바일 375·작은 폰 360 세 뷰. 상태·데이터는 읽기만 한다.
"""
import asyncio
import os
import json
import urllib.request

from playwright.async_api import async_playwright

URL = "https://firsteye.kr/team"
OUT = "/workspace/work/firsteye-site/shots"
# 팀 코드는 저장소에 남기지 않는다 — 실행할 때 TEAM_PIN 환경변수로 넣는다
PIN = os.environ.get("TEAM_PIN", "")
if not PIN:
    raise SystemExit("TEAM_PIN 환경변수에 /team Access Code 를 넣어 주세요")


def api(path):
    req = urllib.request.Request(f"https://firsteye.kr/api/crm?p={path}",
                                 headers={"X-Team-Token": api.tok})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read())


api.tok = ""


async def login(pg):
    await pg.goto(URL, wait_until="domcontentloaded")
    await pg.wait_for_selector("#pin")
    await pg.fill("#pin", PIN)
    await pg.click("#loginBtn")
    await pg.wait_for_selector(".card", timeout=15000)
    await pg.wait_for_timeout(700)


async def names(pg):
    n = await pg.locator(".card").count()
    return [await pg.locator(".card h3").nth(i).inner_text() for i in range(n)]


async def main():
    tok = json.loads(urllib.request.urlopen(urllib.request.Request(
        "https://firsteye.kr/api/crm?p=login", data=json.dumps({"pin": PIN}).encode(), method="POST",
        headers={"Content-Type": "application/json"}), timeout=25).read())["token"]
    api.tok = tok
    leads = api("leads")
    print("· 라이브 업체 수:", leads["count"])
    print("· 상태 분포:", {})
    async with async_playwright() as p:
        b = await p.chromium.launch()

        # ---- 데스크톱 1280
        ctx = await b.new_context(viewport={"width": 1280, "height": 900}, locale="ko-KR")
        pg = await ctx.new_page()
        await login(pg)
        await pg.screenshot(path=f"{OUT}/team-d1-desktop-list.png")
        print("· 데스크톱 정렬 셀렉트:", await pg.eval_on_selector("#sortFilter", "e=>({w:e.clientWidth, text:e.options[e.selectedIndex].text})"))

        await pg.select_option("#regionFilter", "대전 서구")
        await pg.wait_for_timeout(250)
        print("· 대전 서구 →", await names(pg))
        await pg.screenshot(path=f"{OUT}/team-d2-desktop-region.png")

        await pg.select_option("#regionFilter", "")
        await pg.select_option("#sortFilter", "next")
        await pg.wait_for_timeout(250)
        print("· 연락일순 →", (await names(pg))[:3])
        await pg.screenshot(path=f"{OUT}/team-d3-desktop-next-sort.png")

        # 실제 업체 상세(읽기만) — 상태 칩에 '진단 예정'이 보이는 화면
        await pg.fill("#q", "궁극의사고학원")
        await pg.wait_for_timeout(300)
        await pg.click(".card")
        await pg.wait_for_selector("#sheet.open")
        await pg.wait_for_timeout(900)
        await pg.screenshot(path=f"{OUT}/team-d4-desktop-status-sheet.png")
        await ctx.close()

        # ---- 모바일 375 / 작은 폰 360
        for label, w, h in (("m", 375, 812), ("s", 360, 740)):
            ctx = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                                      locale="ko-KR", is_mobile=True, has_touch=True)
            pg = await ctx.new_page()
            await login(pg)
            geo = await pg.evaluate("""() => {
              const r=(id)=>{const e=document.getElementById(id); if(!e) return null; const b=e.getBoundingClientRect();
                return {y:Math.round(b.y), w:Math.round(b.width)};};
              return {owner:r('ownerFilter'), region:r('regionFilter'), cat:r('categoryFilter'), sort:r('sortFilter'),
                      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                      sortText: document.getElementById('sortFilter').options[document.getElementById('sortFilter').selectedIndex].text};
            }""")
            print(f"· [{w}px] 줄={geo['owner']['y']==geo['sort']['y']} 폭={[geo['owner']['w'],geo['region']['w'],geo['cat']['w'],geo['sort']['w']]} 넘침={geo['overflow']} 정렬표시='{geo['sortText']}'")
            await pg.screenshot(path=f"{OUT}/team-{label}1-filters-{w}.png")

            if w == 375:
                await pg.click("#fabNew")
                await pg.wait_for_timeout(400)
                await pg.screenshot(path=f"{OUT}/team-m5-new-modal.png")
                print("· 새 업체 모달 영업시간 칸:", await pg.eval_on_selector("#nHours", "e=>e.placeholder"))
                await pg.click("#newCancel")

            await pg.select_option("#regionFilter", "대전 서구")
            await pg.wait_for_timeout(250)
            print(f"· [{w}px] 대전 서구 → {len(await names(pg))}곳")
            await pg.screenshot(path=f"{OUT}/team-{label}2-region.png")

            await pg.select_option("#regionFilter", "")
            await pg.select_option("#sortFilter", "next")
            await pg.wait_for_timeout(250)
            print(f"· [{w}px] 연락일순 → {(await names(pg))[:2]}")
            await pg.screenshot(path=f"{OUT}/team-{label}3-next-sort.png")

            await pg.fill("#q", "궁극의사고학원")
            await pg.wait_for_timeout(300)
            await pg.click(".card")
            await pg.wait_for_selector("#sheet.open")
            await pg.wait_for_timeout(900)
            await pg.screenshot(path=f"{OUT}/team-{label}4-status-sheet.png")
            await ctx.close()
        await b.close()


asyncio.run(main())
