#!/usr/bin/env python3
"""`/team` 추가 검증 — 지역·업종 드롭다운 필터(즉시·무요청) + 상세 시트 메모 수정.

스크린샷: qa-team/f1-filter-row.png, f2-region-filter.png, f3-note-edit.png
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
    lead = api("leads", "POST", {"name": "테스트피부과", "phone": "042-000-4444", "region": "대전 유성구",
                                 "category": "피부과", "note": "처음 메모"}, token=tok)["lead"]
    lid = lead["id"]
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch()
            ctx = await b.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2,
                                      locale="ko-KR", is_mobile=True, has_touch=True)
            pg = await ctx.new_page()
            calls = {"n": 0}
            pg.on("request", lambda r: calls.__setitem__("n", calls["n"] + 1)
                  if "/api/crm" in r.url and r.method == "GET" and "p=leads" == r.url.split("?p=")[-1].split("&")[0] else None)
            pg.on("pageerror", lambda e: print("pageerror:", e))
            await pg.goto(URL, wait_until="domcontentloaded")
            await pg.wait_for_selector("#pin")
            await pg.fill("#pin", PIN)
            await pg.click("#loginBtn")
            await pg.wait_for_selector("#app:not([hidden])")
            await pg.wait_for_selector(".card", timeout=12000)
            await pg.wait_for_timeout(600)

            # 0) 필터 줄 배치
            box = await pg.evaluate("""() => {
              const r = (id) => { const e=document.getElementById(id).getBoundingClientRect();
                return {x:Math.round(e.x), y:Math.round(e.y), w:Math.round(e.width), h:Math.round(e.height)}; };
              return {owner:r('ownerFilter'), region:r('regionFilter'), cat:r('categoryFilter'),
                      btn:r('newBtn'), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth};
            }""")
            same_row = box["owner"]["y"] == box["region"]["y"] == box["cat"]["y"] == box["btn"]["y"]
            print(f"· 필터 줄: 같은 줄={same_row} / 폭 owner={box['owner']['w']} region={box['region']['w']} "
                  f"cat={box['cat']['w']} btn={box['btn']['w']} / 가로넘침={box['overflow']}")
            opts = await pg.evaluate("""() => ({
              region: Array.from(document.getElementById('regionFilter').options).map(o=>o.textContent),
              category: Array.from(document.getElementById('categoryFilter').options).map(o=>o.textContent)
            })""")
            print("· 지역 옵션 =", opts["region"])
            print("· 업종 옵션 =", opts["category"])
            await pg.screenshot(path=f"{OUT}/f1-filter-row.png")

            # 1) 지역 필터 — 즉시(요청 0)
            await pg.select_option("#regionFilter", "대전 유성구")
            await pg.wait_for_timeout(120)
            names = [await pg.locator(".card h3").nth(i).inner_text() for i in range(await pg.locator(".card").count())]
            print(f"· 지역 '대전 유성구' → {names} · 요청증가 {calls['n']}")
            await pg.screenshot(path=f"{OUT}/f2-region-filter.png")

            # 2) 업종 필터
            await pg.select_option("#categoryFilter", "피부과")
            await pg.wait_for_timeout(120)
            names = [await pg.locator(".card h3").nth(i).inner_text() for i in range(await pg.locator(".card").count())]
            print(f"· + 업종 '피부과' → {names} · 요청증가 {calls['n']}")
            # 3) 조합 후 풀기
            await pg.select_option("#regionFilter", "")
            await pg.select_option("#categoryFilter", "")
            await pg.wait_for_timeout(150)
            print(f"· 필터 해제 후 카드 {await pg.locator('.card').count()}개 · 요청증가 {calls['n']}")

            # 4) 상세 시트 메모 수정
            await pg.fill("#q", "테스트피부과")
            await pg.wait_for_timeout(150)
            await pg.click(".card")
            await pg.wait_for_selector("#sheet.open")
            await pg.wait_for_timeout(900)
            before = api(f"leads/{lid}", token=tok)["lead"]["note"]
            await pg.fill("#noteInput", "원장님 성향: 꼼꼼함 · 오전 방문 선호")
            await pg.click("#noteSave")
            await pg.wait_for_timeout(1000)
            after = api(f"leads/{lid}", token=tok)["lead"]["note"]
            print(f"· 메모 수정: '{before}' → '{after}'")
            await pg.screenshot(path=f"{OUT}/f3-note-edit.png")
            # 포커스 아웃으로도 저장되는지
            await pg.fill("#noteInput", "포커스 아웃 저장 확인")
            await pg.click("#sheetBody h2")   # 시트 안 다른 곳 → [저장] 없이 blur
            await pg.wait_for_timeout(900)
            after2 = api(f"leads/{lid}", token=tok)["lead"]["note"]
            print(f"· blur 저장 확인 → '{after2}'")
            await b.close()
    finally:
        api(f"leads/{lid}", "DELETE", token=tok)
        api("logout", "POST", token=tok)
        print("· 정리: 테스트피부과 삭제")


asyncio.run(main())
