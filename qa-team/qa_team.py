#!/usr/bin/env python3
"""에오메이트 팀 미니 CRM(`/team`) 실동작 검증 — 모바일 375 · PC 1280.

Access Code(PIN)만으로 로그인 → 새 업체 등록 → 중복 경고 → 상담 로그/거절 사유 → 새로고침 유지
→ 팀원(member) 권한 화면 → 팀원 관리(admin). 테스트로 만든 데이터는 마지막에 지운다.
"""
import asyncio
import json
import os

from playwright.async_api import async_playwright

URL = "https://aeomate.kr/team"
OUT = "/workspace/work/firsteye-site/qa-team"
# 팀 코드는 저장소에 남기지 않는다 — 실행할 때 TEAM_PIN(관리자)·TEAM_MEMBER_PIN 환경변수로 넣는다
ADMIN = ("최승호", os.environ.get("TEAM_PIN", ""))
MEMBER = ("노종혁", os.environ.get("TEAM_MEMBER_PIN", ""))
if not ADMIN[1] or not MEMBER[1]:
    raise SystemExit("TEAM_PIN·TEAM_MEMBER_PIN 환경변수를 넣어 주세요")
TEST = {"name": "테스트치과의원", "cat": "치과", "region": "대전 서구 테스트동", "phone": "042-000-0000"}

log = []


def note(msg):
    log.append(msg)
    print("·", msg, flush=True)


async def login(pg, pin):
    await pg.goto(URL, wait_until="domcontentloaded", timeout=60000)
    await pg.wait_for_selector("#pin", timeout=20000)
    await pg.fill("#pin", pin)
    await pg.click("#loginBtn")
    await pg.wait_for_selector("#app:not([hidden])", timeout=25000)
    await pg.wait_for_timeout(900)


async def shot(pg, name, full=False):
    await pg.screenshot(path=f"{OUT}/{name}.png", full_page=full)
    return f"{OUT}/{name}.png"


async def mobile(p):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2,
                                    locale="ko-KR", is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
    pg.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)

    # 1) Access 화면 — 브랜드·용도 문구가 없어야 한다
    await pg.goto(URL, wait_until="domcontentloaded", timeout=60000)
    await pg.wait_for_selector("#pin", timeout=20000)
    text = (await pg.inner_text("#login")).strip().replace("\n", " | ")
    title = await pg.title()
    leak = [w for w in ("에오메이트", "AEOMATE", "영업", "CRM", "DB") if w in text or w in title]
    note(f"모바일: Access 화면 문구 = '{text}' / title='{title}' / 브랜드 노출={leak or '없음'} · {await shot(pg, 'm1-login')}")

    # 2) 틀린 코드
    await pg.fill("#pin", "0000")
    await pg.click("#loginBtn")
    await pg.wait_for_selector("#loginErr:not([hidden])", timeout=15000)
    note("모바일: 틀린 코드 문구 = " + await pg.inner_text("#loginErr"))

    # 3) PIN 만으로 관리자 로그인
    await login(pg, ADMIN[1])
    who = await pg.inner_text("#meName")
    cards = await pg.locator(".card").count()
    note(f"모바일: 코드 {ADMIN[1]} 로그인 → {who} · 카드 {cards}개 · {await shot(pg, 'm2-list')}")

    # 4) 검색
    await pg.fill("#q", "김세종")
    await pg.wait_for_timeout(900)
    note("모바일: '김세종' 검색 결과 " + str(await pg.locator(".card").count()) + "개 · " + await shot(pg, "m3-search"))
    await pg.fill("#q", "")
    await pg.wait_for_timeout(800)

    # 5) 새 업체 등록
    await pg.click("#newBtn")
    await pg.fill("#nName", TEST["name"])
    await pg.fill("#nCat", TEST["cat"])
    await pg.fill("#nRegion", TEST["region"])
    await pg.fill("#nPhone", TEST["phone"])
    await pg.fill("#nNote", "QA 자동 검증용 — 확인 후 삭제")
    note("모바일: 새 업체 입력 · " + await shot(pg, "m4-new"))
    await pg.click("#newSave")
    await pg.wait_for_selector("#sheet.open", timeout=20000)
    await pg.wait_for_timeout(800)
    note("모바일: 등록 후 상세 시트 열림 · " + await shot(pg, "m5-sheet-new"))

    # 6) 상태 변경 + 상담 로그·거절 사유
    await pg.click('#statusBtns [data-st="진단전달"]')
    await pg.wait_for_timeout(1200)
    await pg.click('.tag-line [data-act="방문"]')
    await pg.fill("#logContent", "원장님 1차 상담, AI 검색 노출 관심 있음")
    await pg.fill("#logReject", "예산 없음 — 내년 3월 재접촉")
    await pg.fill("#logNext", "2027-03-02")
    await pg.click("#logSave")
    await pg.wait_for_timeout(1500)
    logs_n = await pg.locator(".log").count()
    note(f"모바일: 상태 변경 + 로그 저장 → 타임라인 {logs_n}건 · " + await shot(pg, "m6-timeline"))

    # 7) 중복 등록 → 409 경고
    await pg.click("#sheetClose")
    await pg.wait_for_timeout(500)
    await pg.click("#newBtn")
    await pg.fill("#nName", "테스트치과 다른이름")
    await pg.fill("#nPhone", TEST["phone"])
    await pg.click("#newSave")
    await pg.wait_for_selector("#newDup:not([hidden])", timeout=15000)
    dup_text = await pg.inner_text("#newDup")
    note("모바일: 중복 경고 = " + dup_text.replace("\n", " / ") + " · " + await shot(pg, "m7-duplicate"))
    await pg.click("#dupOpen")
    await pg.wait_for_selector("#sheet.open", timeout=15000)
    await pg.wait_for_timeout(600)
    note("모바일: 중복 경고에서 기존 업체 열기 OK")

    # 8) 새로고침 후 유지(localStorage 세션 + 서버 데이터)
    await pg.reload(wait_until="domcontentloaded")
    await pg.wait_for_selector("#app:not([hidden])", timeout=20000)
    await pg.wait_for_timeout(1500)
    title_card = await pg.inner_text(".card h3")
    note(f"모바일: 새로고침 후 로그인 유지, 첫 카드 = {title_card} · " + await shot(pg, "m8-reload"))

    # 9) PWA·noindex 확인
    info = await pg.evaluate("""() => ({
      manifest: document.querySelector('link[rel=manifest]').getAttribute('href'),
      apple: !!document.querySelector('link[rel=apple-touch-icon]'),
      robots: document.querySelector('meta[name=robots]').content,
      theme: document.querySelector('meta[name=theme-color]').content,
      hscroll: document.documentElement.scrollWidth - document.documentElement.clientWidth
    })""")
    note("모바일: PWA " + json.dumps(info, ensure_ascii=False))
    await pg.context.close()
    await browser.close()
    return errs


async def member(p):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport={"width": 375, "height": 812}, locale="ko-KR", is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    await login(pg, MEMBER[1])
    who = await pg.inner_text("#meName")
    admin_btn = await pg.locator("#membersBtn").is_visible()
    note(f"모바일(팀원 {who}): 코드만으로 로그인 OK, 팀원관리 버튼 노출={admin_btn}")
    await pg.fill("#q", "김세종")
    await pg.wait_for_timeout(900)
    await pg.click(".card")
    await pg.wait_for_selector("#sheet.open", timeout=15000)
    await pg.wait_for_timeout(700)
    claim = await pg.locator("#claimBtn").count()
    delbtn = await pg.locator("#delBtn").count()
    disabled = await pg.locator('#statusBtns [data-st][disabled]').count()
    note(f"모바일(팀원): 빈 담당 업체 → 선점버튼 {claim}, 삭제버튼 {delbtn}, 상태버튼 비활성 {disabled}/5 · " + await shot(pg, "m9-member"))
    await pg.click("#claimBtn")
    await pg.wait_for_timeout(1500)
    editable = await pg.locator('#statusBtns [data-st]:not([disabled])').count()
    note(f"모바일(팀원): 선점 후 수정 가능한 상태버튼 {editable}/5 · " + await shot(pg, "m10-member-claimed"))
    if await pg.locator("#releaseBtn").count():
        await pg.click("#releaseBtn")
        await pg.wait_for_timeout(1200)
        note("모바일(팀원): 담당 내려놓기로 원상복구")
    await ctx.close()
    await browser.close()


async def admin_members(p):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2, locale="ko-KR",
                                    is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    await login(pg, ADMIN[1])
    await pg.click("#membersBtn")
    await pg.wait_for_selector("#membersModal .member-row", timeout=15000)
    rows = await pg.locator("#membersModal .member-row").count()
    names = [await pg.locator("#membersModal .member-row .nm").nth(i).inner_text() for i in range(rows)]
    note(f"모바일(관리자): 팀원 {rows}명 = {names} · " + await shot(pg, "m11-members"))
    await ctx.close()
    await browser.close()


async def desktop(p):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport={"width": 1280, "height": 900}, locale="ko-KR")
    pg = await ctx.new_page()
    await pg.goto(URL, wait_until="domcontentloaded", timeout=60000)
    await pg.wait_for_selector("#pin", timeout=20000)
    note("PC: Access 화면 · " + await shot(pg, "d0-access"))
    await login(pg, ADMIN[1])
    note("PC: 로그인 후 목록 · " + await shot(pg, "d1-list"))
    await pg.fill("#q", "테스트")
    await pg.wait_for_timeout(900)
    await pg.click(".card")
    await pg.wait_for_selector("#sheet.open", timeout=15000)
    await pg.wait_for_timeout(800)
    note("PC: 상세 시트 · " + await shot(pg, "d2-sheet"))
    await pg.click("#sheetClose")
    await pg.wait_for_timeout(400)
    await pg.click("#newBtn")
    await pg.fill("#nName", "테스트치과의원")
    await pg.fill("#nPhone", "042-000-0000")
    await pg.click("#newSave")
    await pg.wait_for_selector("#newDup:not([hidden])", timeout=15000)
    note("PC: 중복 경고 · " + await shot(pg, "d3-duplicate"))
    await pg.click("#newCancel")
    await ctx.close()
    await browser.close()


async def cleanup():
    import urllib.request
    base = "https://aeomate.kr/api/crm"

    def req(path, method="GET", body=None, token=None):
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(f"{base}?p={path}", data=data, method=method,
                                   headers={"Content-Type": "application/json", **({"X-Team-Token": token} if token else {})})
        with urllib.request.urlopen(r, timeout=20) as resp:
            return json.loads(resp.read())

    tok = req("login", "POST", {"pin": ADMIN[1]})["token"]
    rows = req("leads", token=tok)["leads"]
    gone = []
    for row in rows:
        if row["name"].startswith("테스트치과"):
            req(f"leads/{row['id']}", "DELETE", token=tok)
            gone.append(row["name"])
    left = [r["name"] for r in req("leads", token=tok)["leads"]]
    req("logout", "POST", token=tok)
    note(f"정리: 삭제 {gone or '없음'} / 남은 업체 {left}")


async def main():
    async with async_playwright() as p:
        errs = await mobile(p)
        await member(p)
        await admin_members(p)
        await desktop(p)
    note("브라우저 오류: " + (json.dumps(errs[:6], ensure_ascii=False) if errs else "없음"))
    await cleanup()


if __name__ == "__main__":
    asyncio.run(main())
