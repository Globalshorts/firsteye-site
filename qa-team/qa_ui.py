#!/usr/bin/env python3
"""`/team` UI 세부 검증 — 모달 배경(백드롭) 어둡기 · 상세 시트 전화번호 바로 수정.

스크린샷: qa-team/u1-backdrop-sheet.png, u2-backdrop-new.png, u3-backdrop-members.png, u4-phone-edit.png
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
    lead = api("leads", "POST", {"name": "테스트치과의원", "phone": "042-000-0000",
                                 "region": "대전 서구 테스트동", "category": "치과"}, token=tok)["lead"]
    lid = lead["id"]
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch()
            ctx = await b.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2,
                                      locale="ko-KR", is_mobile=True, has_touch=True)
            pg = await ctx.new_page()
            pg.on("pageerror", lambda e: print("pageerror:", e))
            await pg.goto(URL, wait_until="domcontentloaded")
            await pg.wait_for_selector("#pin")
            await pg.fill("#pin", PIN)
            await pg.click("#loginBtn")
            await pg.wait_for_selector("#app:not([hidden])")
            await pg.wait_for_selector(".card", timeout=10000)
            await pg.wait_for_timeout(400)

            # 1) 새 업체 모달 배경
            await pg.click("#newBtn")
            await pg.wait_for_timeout(400)
            bg = await pg.evaluate("()=>getComputedStyle(document.getElementById('newModal')).backgroundColor")
            blur = await pg.evaluate("()=>getComputedStyle(document.getElementById('newModal')).backdropFilter")
            await pg.screenshot(path=f"{OUT}/u2-backdrop-new.png")
            print(f"· 새 업체 모달 배경 = {bg} / blur = {blur}")
            await pg.click("#newCancel")
            await pg.wait_for_timeout(300)

            # 2) 상세 시트 배경 + 전화번호 수정
            await pg.fill("#q", "테스트치과")
            await pg.wait_for_timeout(200)
            await pg.click(".card")
            await pg.wait_for_selector("#sheet.open")
            await pg.wait_for_timeout(900)
            scrim = await pg.evaluate("()=>getComputedStyle(document.getElementById('scrim')).backgroundColor")
            await pg.screenshot(path=f"{OUT}/u1-backdrop-sheet.png")
            print(f"· 상세 시트 스크림 배경 = {scrim}")

            old_href = await pg.get_attribute(".call-big", "href")
            await pg.fill("#phoneInput", "042-123-9876")
            await pg.press("#phoneInput", "Enter")     # Enter → 저장
            await pg.wait_for_timeout(900)
            new_href = await pg.get_attribute(".call-big", "href")
            server_phone = api(f"leads/{lid}", token=tok)["lead"]["phone"]
            print(f"· 전화번호 수정: tel {old_href} → {new_href} / 서버값 {server_phone}")
            await pg.screenshot(path=f"{OUT}/u4-phone-edit.png")

            # 3) 중복 번호로 바꾸면 409 안내 + 원복
            before = api(f"leads/{lid}", token=tok)["lead"]["phone"]
            await pg.fill("#phoneInput", "042-484-3075")   # 김세종한의원 번호
            await pg.press("#phoneInput", "Enter")
            await pg.wait_for_timeout(1200)
            toast = await pg.inner_text("#toast") if await pg.locator("#toast").is_visible() else ""
            after = api(f"leads/{lid}", token=tok)["lead"]["phone"]
            print(f"· 중복 번호 입력 → 토스트 '{toast}' / 서버값 유지 = {after == before} ({after})")
            await pg.screenshot(path=f"{OUT}/u5-phone-duplicate.png")

            # 4) 팀원 관리 모달 배경
            await pg.click("#sheetClose")
            await pg.wait_for_timeout(400)
            await pg.click("#membersBtn")
            await pg.wait_for_selector("#membersModal .member-row")
            mg_bg = await pg.evaluate("()=>getComputedStyle(document.getElementById('membersModal')).backgroundColor")
            await pg.screenshot(path=f"{OUT}/u3-backdrop-members.png")
            print(f"· 팀원 관리 모달 배경 = {mg_bg}")
            await b.close()
    finally:
        api(f"leads/{lid}", "DELETE", token=tok)
        api("logout", "POST", token=tok)
        print("· 정리: 테스트치과의원 삭제")


asyncio.run(main())
