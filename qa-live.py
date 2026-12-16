import asyncio, json
from playwright.async_api import async_playwright

URL = "https://firsteye-site.vercel.app/"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
OUT = "qa"

async def capture(p, name, w, h, slices=14):
    b = await p.chromium.launch(args=["--disable-blink-features=AutomationControlled"])
    ctx = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, locale="ko-KR", user_agent=UA)
    pg = await ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    await pg.goto(URL, wait_until="load", timeout=45000)
    await pg.wait_for_timeout(2500)
    info = await pg.evaluate("""() => ({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,h:document.documentElement.scrollHeight})""")
    print(name, json.dumps(info), "pageerrors:", errs)
    await pg.screenshot(path=f"{OUT}/{name}-hero.png")
    await pg.screenshot(path=f"{OUT}/{name}-full.png", full_page=True)
    y, i = 0, 1
    while y < info["h"] and i <= slices:
        await pg.evaluate(f"window.scrollTo(0,{y})")
        await pg.wait_for_timeout(250)
        await pg.screenshot(path=f"{OUT}/{name}-s{i:02d}.png")
        y += h
        i += 1
    await b.close()

async def form_test(p):
    b = await p.chromium.launch(args=["--disable-blink-features=AutomationControlled"])
    ctx = await b.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1, locale="ko-KR", user_agent=UA)
    pg = await ctx.new_page()
    await pg.goto(URL + "#inquiry", wait_until="load", timeout=45000)
    await pg.wait_for_timeout(1500)
    await pg.fill("#f-company", "배포검증(테스트)")
    await pg.fill("#f-industry", "검증 / 대전 서구")
    await pg.fill("#f-phone", "010-0000-0000")
    await pg.select_option("#f-plan", "스탠다드")
    await pg.fill("#f-memo", "사이트 배포·폼 동작 확인용 자동 테스트입니다. 무시해 주세요.")
    await pg.check("#f-agree")
    await pg.click("#submitBtn")
    await pg.wait_for_timeout(3000)
    msg = await pg.inner_text("#formMsg")
    print("form message:", msg)
    el = await pg.query_selector(".form-card")
    await el.scroll_into_view_if_needed()
    await pg.wait_for_timeout(400)
    await el.screenshot(path=f"{OUT}/form-result.png")
    await b.close()

async def main():
    async with async_playwright() as p:
        await capture(p, "live-pc", 1280, 900)
        await capture(p, "live-m", 375, 812)
        await form_test(p)

asyncio.run(main())
