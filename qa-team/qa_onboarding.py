#!/usr/bin/env python3
"""사장님 직접 입력 폼(/onboarding) + /team 온보딩 연동 라이브 E2E (2026-12-18).

모바일 375px·PC 1280px에서 실제 사진을 첨부해 제출하고, 영업 DB 연결·/team 화면(목록·사진·리드 상세)을 확인한다.
테스트 제출건·임시 업체는 실행 뒤 별도로 정리한다.

실행: TEAM_PIN=**** python3 qa-team/qa_onboarding.py
스크린샷: shots/onboarding-*.png, shots/team-onboarding-*.png
"""
import asyncio
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

from playwright.async_api import async_playwright

URL = "https://firsteye.kr/onboarding"
TEAM_URL = "https://firsteye.kr/team"
API = "https://firsteye.kr/api/crm"
OUT = "/workspace/work/firsteye-site/shots"
PIN = os.environ.get("TEAM_PIN", "")
IMGS = [
    "/workspace/scratch/onboarding-test-big.jpg",   # 3000px → 1600px 로 줄어드는지
    "/workspace/downloads/cafe-1525.jpg",
    "/workspace/downloads/cafe-lakeview.jpg",
    "/workspace/downloads/cheongchundududu.jpg",
]
IPHONE_UA = ("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 "
             "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")


def api(path, method="GET", body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["X-Team-Token"] = token
    req = urllib.request.Request(f"{API}?p={path}", data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


async def fill_form(pg, *, company, price_line):
    await pg.fill("#company", company)
    await pg.fill("#industry", "한의원" if "한의원" in company else "카페")
    await pg.fill("#ceo_name", "김테스트")
    await pg.fill("#phone", "042-000-0000" if "한의원" in company else "042-000-0001")
    await pg.fill("#address", "대전 서구 둔산로 123, 2층")
    await pg.fill("#hours", "평일 09:00~19:00 · 토요일 09:00~13:00 · 일요일 휴무")
    await pg.click('label.chip:has-text("주차 가능")')
    await pg.fill("#parkingDetail", "건물 뒤 주차장 2대 무료")
    await pg.fill("#services", price_line)
    qs = pg.locator(".faq-q")
    ans = pg.locator(".faq-a")
    await qs.nth(0).fill("예약 없이 방문해도 되나요?")
    await ans.nth(0).fill("네, 평일에는 예약 없이 방문 가능합니다.")
    await qs.nth(1).fill("주차는 무료인가요?")
    await ans.nth(1).fill("건물 뒤 주차장 2대까지 무료입니다.")
    await qs.nth(2).fill("주말에도 운영하나요?")
    await ans.nth(2).fill("토요일은 오후 1시까지 운영하고 일요일은 휴무입니다.")
    await pg.click("#faqAdd")
    await qs.nth(3).fill("공휴일은 쉬나요?")
    await ans.nth(3).fill("공휴일은 휴무입니다.")
    await pg.fill("#requests", "사진은 카톡으로 하나 더 보내드릴게요. 12월 24일 전에 오픈하고 싶어요.")
    await pg.click('label.chip:has-text("스탠다드")')
    await pg.fill("#manager", "승호")


async def submit_and_wait(pg, log_tag):
    await pg.wait_for_selector(".thumb", timeout=5000)
    sizes = await pg.eval_on_selector_all(".thumb .sz", "els => els.map(e => e.textContent)")
    count = await pg.inner_text("#photoCount")
    async with pg.expect_response(lambda r: r.url.endswith("/api/onboarding") and r.request.method == "POST") as info:
        await pg.click("#submitBtn")
    resp = await info.value
    data = await resp.json()
    await pg.wait_for_selector("#done:not([hidden])", timeout=15000)
    ref = await pg.inner_text("#doneRef")
    summary = (await pg.inner_text("#doneSummary")).replace("\n", " | ")
    print(f"[{log_tag}] status={resp.status} resp={json.dumps(data, ensure_ascii=False)}")
    print(f"[{log_tag}] photos={count} sizes={sizes} done_ref={ref}")
    print(f"[{log_tag}] done_summary={summary}")
    assert resp.status == 200 and data.get("ok"), data
    assert ref == data.get("ref"), (ref, data)
    assert await pg.locator("#done h2").inner_text() == "접수 완료되었습니다"
    return data


async def main():
    if not PIN:
        raise SystemExit("TEAM_PIN 환경변수에 /team Access Code 를 넣어 주세요")
    status, login = api("login", "POST", {"pin": PIN})
    assert status == 200 and login.get("ok"), login
    token = login["token"]
    results = {}
    status, created = api("leads", "POST", {
        "name": "온보딩테스트한의원", "phone": "042-000-0000", "category": "한의원",
        "region": "대전 서구 테스트동", "note": "QA 임시 업체",
    }, token)
    assert status == 201, created
    lead_id = created["lead"]["id"]
    results["temp_lead_id"] = lead_id
    print("temp lead id:", lead_id)

    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch()
            errors = []

            # ---------------- 모바일 375px
            ctx = await browser.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2,
                                            is_mobile=True, has_touch=True, locale="ko-KR", user_agent=IPHONE_UA)
            pg = await ctx.new_page()
            pg.on("pageerror", lambda e: errors.append("m pageerror: " + str(e)))
            pg.on("console", lambda m: errors.append("m console: " + m.text) if m.type == "error" else None)
            await pg.goto(URL, wait_until="networkidle")
            print("m title:", await pg.title())
            print("m robots:", await pg.locator('meta[name="robots"]').get_attribute("content"))
            overflow = await pg.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            print("m horizontal overflow px:", overflow)
            await pg.screenshot(path=f"{OUT}/onboarding-m1-top-375.png")
            # 빈 제출 → 필수 안내
            await pg.click("#submitBtn")
            print("m empty submit error:", await pg.inner_text("#formErr"))
            assert "상호명" in await pg.inner_text("#formErr")
            await fill_form(pg, company="온보딩테스트한의원", price_line="첩약 150,000원부터\n추나요법 60,000원\n주차 무료")
            await pg.screenshot(path=f"{OUT}/onboarding-m2-form-full-375.png", full_page=True)
            await pg.locator("#sec-photos").scroll_into_view_if_needed()
            await pg.set_input_files("#photoInput", IMGS)
            await pg.wait_for_function("n => document.querySelectorAll('.thumb').length === n", arg=len(IMGS), timeout=30000)
            await pg.wait_for_timeout(300)
            await pg.screenshot(path=f"{OUT}/onboarding-m3-photos-375.png")
            # 썸네일 삭제 → 다시 추가 (개별 삭제 확인)
            await pg.locator(".rm-photo").nth(3).click()
            print("m after remove count:", await pg.inner_text("#photoCount"))
            assert await pg.locator(".thumb").count() == len(IMGS) - 1
            await pg.set_input_files("#photoInput", IMGS[3:])
            await pg.wait_for_function("n => document.querySelectorAll('.thumb').length === n", arg=len(IMGS), timeout=30000)
            await pg.check("#agree")
            m_data = await submit_and_wait(pg, "mobile")
            await pg.screenshot(path=f"{OUT}/onboarding-m4-done-375.png")
            results["mobile"] = m_data
            await ctx.close()

            # ---------------- PC 1280px
            ctx = await browser.new_context(viewport={"width": 1280, "height": 900}, locale="ko-KR")
            pg = await ctx.new_page()
            pg.on("pageerror", lambda e: errors.append("pc pageerror: " + str(e)))
            pg.on("console", lambda m: errors.append("pc console: " + m.text) if m.type == "error" else None)
            await pg.goto(URL, wait_until="networkidle")
            await pg.screenshot(path=f"{OUT}/onboarding-pc1-top-1280.png")
            await fill_form(pg, company="온보딩테스트카페", price_line="아메리카노 4,500원\n디카페인 변경 +500원")
            await pg.screenshot(path=f"{OUT}/onboarding-pc2-form-full-1280.png", full_page=True)
            await pg.set_input_files("#photoInput", IMGS[:3])
            await pg.wait_for_function("n => document.querySelectorAll('.thumb').length === n", arg=3, timeout=30000)
            await pg.check("#agree")
            pc_data = await submit_and_wait(pg, "pc")
            await pg.screenshot(path=f"{OUT}/onboarding-pc3-done-1280.png")
            results["pc"] = pc_data
            await ctx.close()

            # ---------------- /team 연동 확인 (모바일)
            ctx = await browser.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2,
                                            is_mobile=True, has_touch=True, locale="ko-KR")
            pg = await ctx.new_page()
            pg.on("pageerror", lambda e: errors.append("team-m pageerror: " + str(e)))
            await pg.goto(TEAM_URL, wait_until="domcontentloaded")
            await pg.fill("#pin", PIN)
            await pg.click("#loginBtn")
            await pg.wait_for_selector("#app:not([hidden])")
            await pg.wait_for_selector(".card", timeout=10000)
            await pg.click("#onboardBtn")
            await pg.wait_for_selector("#onboardModal:not([hidden]) .ob-card", timeout=10000)
            await pg.wait_for_function("() => { const imgs=[...document.querySelectorAll('#onboardModal img.ob-photo')]; return imgs.length > 0 && imgs.every(i => (i.complete && i.naturalWidth > 0) || i.classList.contains('broken')); }", timeout=25000)
            loaded = await pg.evaluate("() => [...document.querySelectorAll('#onboardModal img.ob-photo')].filter(i => i.naturalWidth > 0).length")
            total = await pg.locator("#onboardModal img.ob-photo").count()
            print(f"team modal photos_loaded={loaded}/{total}")
            assert loaded == total, f"modal photos {loaded}/{total}"
            cards = await pg.locator("#onboardModal .ob-card").count()
            print(f"team-m modal cards={cards}")
            await pg.screenshot(path=f"{OUT}/team-onboarding-m1-modal-375.png")
            await pg.evaluate("() => { const el=[...document.querySelectorAll('#onboardModal .ob-card')].find(c => c.textContent.includes('온보딩테스트한의원')); el && el.querySelector('.ob-photos').scrollIntoView({block:'center'}); }")
            await pg.wait_for_timeout(400)
            await pg.screenshot(path=f"{OUT}/team-onboarding-m2-modal-photos-375.png")
            await pg.click("#onboardClose")
            await pg.fill("#q", "온보딩테스트한의원")
            await pg.wait_for_selector(".card .ob-flag", timeout=5000)
            print("team-m card flag:", await pg.inner_text(".card .ob-flag"))
            print("team-m card hours:", await pg.inner_text(".card .hours"))
            await pg.screenshot(path=f"{OUT}/team-onboarding-m3-card-375.png")
            await pg.click(".card")
            await pg.wait_for_selector("#sheet .ob-sec", timeout=8000)
            await pg.wait_for_function("() => { const imgs=[...document.querySelectorAll('#sheet img.ob-photo')]; return imgs.length > 0 && imgs.every(i => (i.complete && i.naturalWidth > 0) || i.classList.contains('broken')); }", timeout=15000)
            loaded = await pg.evaluate("() => [...document.querySelectorAll('#sheet img.ob-photo')].filter(i => i.naturalWidth > 0).length")
            total = await pg.locator("#sheet img.ob-photo").count()
            print(f"team sheet photos_loaded={loaded}/{total}")
            assert loaded == total, f"sheet photos {loaded}/{total}"
            obtxt = await pg.inner_text("#sheet .ob-sec")
            print("team-m sheet ob text:", obtxt.replace("\n", " | ")[:260])
            await pg.evaluate("() => document.querySelector('#sheet .ob-sec').scrollIntoView({block:'start'})")
            await pg.wait_for_timeout(500)
            await pg.screenshot(path=f"{OUT}/team-onboarding-m4-sheet-375.png")
            await ctx.close()

            # ---------------- /team 연동 확인 (PC)
            ctx = await browser.new_context(viewport={"width": 1280, "height": 900}, locale="ko-KR")
            pg = await ctx.new_page()
            pg.on("pageerror", lambda e: errors.append("team-pc pageerror: " + str(e)))
            await pg.goto(TEAM_URL, wait_until="domcontentloaded")
            await pg.fill("#pin", PIN)
            await pg.click("#loginBtn")
            await pg.wait_for_selector("#app:not([hidden])")
            await pg.wait_for_selector(".card", timeout=10000)
            await pg.click("#onboardBtn")
            await pg.wait_for_selector("#onboardModal:not([hidden]) .ob-card", timeout=10000)
            await pg.wait_for_function("() => { const imgs=[...document.querySelectorAll('#onboardModal img.ob-photo')]; return imgs.length > 0 && imgs.every(i => (i.complete && i.naturalWidth > 0) || i.classList.contains('broken')); }", timeout=25000)
            loaded = await pg.evaluate("() => [...document.querySelectorAll('#onboardModal img.ob-photo')].filter(i => i.naturalWidth > 0).length")
            total = await pg.locator("#onboardModal img.ob-photo").count()
            print(f"team modal photos_loaded={loaded}/{total}")
            assert loaded == total, f"modal photos {loaded}/{total}"
            await pg.wait_for_timeout(400)
            await pg.screenshot(path=f"{OUT}/team-onboarding-d1-modal-1280.png")
            await pg.click("#onboardClose")
            await pg.fill("#q", "온보딩테스트한의원")
            await pg.wait_for_selector(".card .ob-flag", timeout=5000)
            await pg.click(".card")
            await pg.wait_for_selector("#sheet .ob-sec", timeout=8000)
            await pg.wait_for_function("() => { const imgs=[...document.querySelectorAll('#sheet img.ob-photo')]; return imgs.length > 0 && imgs.every(i => (i.complete && i.naturalWidth > 0) || i.classList.contains('broken')); }", timeout=15000)
            loaded = await pg.evaluate("() => [...document.querySelectorAll('#sheet img.ob-photo')].filter(i => i.naturalWidth > 0).length")
            total = await pg.locator("#sheet img.ob-photo").count()
            print(f"team sheet photos_loaded={loaded}/{total}")
            assert loaded == total, f"sheet photos {loaded}/{total}"
            await pg.evaluate("() => document.querySelector('#sheet .ob-sec').scrollIntoView({block:'start'})")
            await pg.wait_for_timeout(500)
            await pg.screenshot(path=f"{OUT}/team-onboarding-d2-sheet-1280.png")
            await ctx.close()
            await browser.close()
            results["js_errors"] = errors
            print("JS errors:", errors)
    finally:
        pass

    # ---------------- 서버 값 확인 (API)
    status, lead = api(f"leads/{lead_id}", token=token)
    print("lead after onboarding:", json.dumps({
        "hours": lead["lead"]["hours"], "note": lead["lead"]["note"],
        "last_log": (lead.get("last_log") or {}).get("content"),
        "last_author": (lead.get("last_log") or {}).get("author"),
    }, ensure_ascii=False))
    status, subs = api("onboarding", token=token)
    mine = [s for s in subs["submissions"] if s["id"] in (results["mobile"]["id"], results["pc"]["id"])]
    print("server submissions (ours):", json.dumps([
        {"id": s["id"], "ref": s["ref"], "company": s["company"], "lead_id": s["lead_id"],
         "photo_count": s["photo_count"], "photos": [p["file"] for p in s["photos"]], "faq": len(s["faq"])}
        for s in mine
    ], ensure_ascii=False))
    Path("/workspace/scratch/onboarding-qa-result.json").write_text(json.dumps(results, ensure_ascii=False, indent=1))
    print("RESULT", json.dumps(results, ensure_ascii=False))
    assert not results.get("js_errors"), results["js_errors"]


if __name__ == "__main__":
    asyncio.run(main())
