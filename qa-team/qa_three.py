#!/usr/bin/env python3
"""`/team` 개선 4가지 라이브 검증(2026-12-17) — 진단 예정 · 연락일순 · 지역 시·구 묶음 · 영업시간 + 상태 6색.

실제 라이브 https://aeomate.kr/team 에 팀 Access Code(TEAM_PIN)로 로그인해 데스크톱(1280)·모바일(375·360) 세 뷰로 확인한다.
실데이터를 건드리지 않도록 임시 업체 하나를 API 로 만들고, 끝나면 지운다(상태·영업시간 변경도 이 업체에서만).

스크린샷: shots/team-*.png
"""
import asyncio
import os
import json
import urllib.request

from playwright.async_api import async_playwright

URL = "https://aeomate.kr/team"
OUT = "/workspace/work/firsteye-site/shots"
# 팀 코드는 저장소에 남기지 않는다 — 실행할 때 TEAM_PIN 환경변수로 넣는다
PIN = os.environ.get("TEAM_PIN", "")
if not PIN:
    raise SystemExit("TEAM_PIN 환경변수에 /team Access Code 를 넣어 주세요")
TEMP_NAME = "테스트업체(자동삭제)"
HOURS = "월-토 09:00~19:00"


def api(path, method="GET", body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"https://aeomate.kr/api/crm?p={path}", data=data, method=method,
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


COLORS_JS = """() => {
  const sts = ['미접촉','진단 예정','진단전달','상담예약','계약','거절'];
  const cls = (s) => 'st-' + s.replace(/\\s+/g,'-');
  const out = {};
  for (const s of sts) {
    const el = document.createElement('span');
    el.className = 'badge ' + cls(s);
    el.textContent = s;
    el.style.position = 'absolute'; el.style.left = '-9999px';
    document.body.appendChild(el);
    const cs = getComputedStyle(el);
    out[s] = {bg: cs.backgroundColor, fg: cs.color, bd: cs.borderTopColor};
    el.remove();
  }
  return out;
}"""

LEGEND_JS = """(arg) => {
  const pairs = arg.pairs;  // [[상태, 클래스], ...]
  const box = document.createElement('div');
  box.id = 'legend-shot';
  box.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#FFFCF8;padding:28px 30px;font-family:sans-serif';
  box.innerHTML = '<div style="font:700 20px/1.4 sans-serif;color:#1E305E;margin-bottom:4px">상태 배지 색</div>'
    + '<div style="font:400 13px/1.5 sans-serif;color:#5B6476;margin-bottom:18px">에오메이트 영업 DB · 상태 6가지</div>'
    + '<div style="display:flex;flex-wrap:wrap;gap:10px;max-width:520px">'
    + pairs.map(pr => '<span class="badge '+pr[1]+'" style="font-size:14px;padding:6px 12px">'+pr[0]+'</span>').join('')
    + '</div>'
    + '<div style="font:700 14px/1.4 sans-serif;color:#1E305E;margin:26px 0 10px">상세 시트에서 고른 상태</div>'
    + '<div class="tag-line" style="max-width:560px">'
    + pairs.map(pr => '<button type="button" class="chip '+pr[1]+'" aria-pressed="true" style="font-size:13.5px;padding:8px 13px">'+pr[0]+'</button>').join('')
    + '</div>';
  document.body.appendChild(box);
  return true;
}"""


async def main():
    tok = api("login", "POST", {"pin": PIN})["token"]
    print("· 로그인 OK (admin)")
    made = api("leads", "POST", {"name": TEMP_NAME, "phone": "042-000-9099", "region": "대전 유성구 봉명동",
                                 "category": "테스트", "status": "미접촉", "hours": HOURS,
                                 "note": "정렬·상태·영업시간 확인용 — 곧 삭제"}, token=tok)["lead"]
    lid = made["id"]
    api(f"leads/{lid}/logs", "POST",
        {"action_type": "전화", "content": "정렬 확인용 임시 기록", "next_action_at": "2026-12-19"}, token=tok)
    print(f"· 임시 업체 생성 id={lid} (다음 연락 2026-12-19 · 영업시간 {HOURS})")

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
            stat = await pg.evaluate("() => Array.from(document.querySelectorAll('#statusChips .chip')).map(o=>o.textContent)")
            sorts = await pg.evaluate("() => Array.from(document.getElementById('sortFilter').options).map(o=>o.textContent)")
            print("· 지역 옵션:", regions)
            print("· 상태 칩:", stat, "/ 정렬:", sorts)
            results.append(("지역 옵션 중복 없음", not any(r.endswith("동") for r in regions)))
            results.append(("지역 시·구 표시", {"대전 서구", "대전 동구", "대전 중구", "청주시 서원구"} <= set(regions)))
            results.append(("상태 칩에 진단 예정", "진단 예정" in stat))
            results.append(("정렬 옵션 2개", sorts == ["최근순", "연락일순"]))

            # 상태 6색이 서로 다른가
            colors = await pg.evaluate(COLORS_JS)
            for s, c in colors.items():
                print(f"   {s}: bg={c['bg']} fg={c['fg']} bd={c['bd']}")
            combos = [(c["bg"], c["fg"], c["bd"]) for c in colors.values()]
            results.append(("상태 6색 모두 다름", len(set(combos)) == len(combos)))
            # 견본 컷(라이브 화면에 임시로 그려 찍고 지운다 — 데이터는 안 건드림)
            await pg.evaluate(LEGEND_JS, {"pairs": [[s, "st-" + s.replace(" ", "-")] for s in colors]})
            legend_ok = await pg.is_visible("#legend-shot")
            if legend_ok:
                await pg.screenshot(path=f"{OUT}/team-status-colors.png")
                await pg.evaluate("() => document.getElementById('legend-shot').remove()")
            results.append(("상태 견본 컷", legend_ok))

            # 영업시간 뱃지
            await pg.fill("#q", TEMP_NAME)
            await pg.wait_for_timeout(300)
            card_hours = await pg.evaluate("() => { const e=document.querySelector('.card .hours'); return e?e.textContent:''; }")
            print("· 카드 영업시간 뱃지:", repr(card_hours))
            results.append(("카드에 영업시간 뱃지", card_hours.strip() == "⏰ " + HOURS))
            await pg.screenshot(path=f"{OUT}/team-d8-desktop-hours-badge.png")

            # 지역 필터 — 대전 서구 하나로 6곳(탄방동·둔산동 포함)
            await pg.fill("#q", "")
            await pg.select_option("#regionFilter", "대전 서구")
            await pg.wait_for_timeout(250)
            west = await cards(pg)
            print(f"· 지역 '대전 서구' → {len(west)}곳")
            results.append(("대전 서구 묶음 6곳", len(west) == 6))
            await pg.screenshot(path=f"{OUT}/team-d2-desktop-region.png")
            await pg.select_option("#regionFilter", "")
            await pg.wait_for_timeout(150)

            # 연락일순
            await pg.select_option("#sortFilter", "next")
            await pg.wait_for_timeout(250)
            order = await cards(pg)
            nx = await nextlines(pg)
            print("· 연락일순 상위:", list(zip(order, nx))[:3])
            results.append(("연락일 빠른 업체가 위", order[0] == TEMP_NAME and order[1] == "궁극의사고학원"))
            results.append(("연락일 없는 업체는 맨 아래", nx[-1] == ""))
            await pg.screenshot(path=f"{OUT}/team-d3-desktop-next-sort.png")
            await pg.select_option("#sortFilter", "")
            await pg.wait_for_timeout(150)

            # 상세 — 영업시간 수정 + 진단 예정 + 새로고침 유지
            await pg.fill("#q", TEMP_NAME)
            await pg.wait_for_timeout(300)
            await pg.click(".card")
            await pg.wait_for_selector("#sheet.open")
            await pg.wait_for_timeout(700)
            await pg.fill("#hoursInput", "매일 10:00~22:00")
            await pg.click("#hoursSave")
            await pg.wait_for_timeout(800)
            await pg.click('#statusBtns [data-st="진단 예정"]')
            await pg.wait_for_timeout(800)
            print("· 시트 배지:", await badges(pg))
            await pg.screenshot(path=f"{OUT}/team-d5-desktop-status-planned.png")
            await pg.click("#sheetClose")
            await pg.wait_for_timeout(400)
            await pg.reload(wait_until="domcontentloaded")
            await pg.wait_for_selector("#app:not([hidden])", timeout=15000)
            await pg.wait_for_selector(".card", timeout=15000)
            await pg.fill("#q", TEMP_NAME)
            await pg.wait_for_timeout(700)
            after = await badges(pg)
            hours_after = await pg.evaluate("() => { const e=document.querySelector('.card .hours'); return e?e.textContent:''; }")
            print("· 새로고침 후 배지/영업시간:", after, repr(hours_after))
            results.append(("진단 예정 새로고침 유지", after == ["진단 예정"]))
            results.append(("영업시간 새로고침 유지", hours_after.strip() == "⏰ 매일 10:00~22:00"))
            await pg.screenshot(path=f"{OUT}/team-d6-desktop-after-reload.png")
            server = api(f"leads/{lid}", token=tok)["lead"]
            print("· 서버 상태/영업시간:", server["status"], repr(server["hours"]))
            results.append(("서버에도 진단 예정·영업시간", server["status"] == "진단 예정" and server["hours"] == "매일 10:00~22:00"))
            print("· pageerror:", errs)
            results.append(("JS 오류 없음", not errs))
            await ctx.close()

            # ================= 모바일 375 / 360 =================
            for label, w in (("m", 375), ("s", 360)):
                ctx = await b.new_context(viewport={"width": w, "height": 812}, device_scale_factor=2,
                                          locale="ko-KR", is_mobile=True, has_touch=True)
                pg = await ctx.new_page()
                await login(pg)
                geo = await pg.evaluate("""() => {
                  const r=(id)=>{const e=document.getElementById(id); if(!e) return null;
                    const b=e.getBoundingClientRect(); return {y:Math.round(b.y), w:Math.round(b.width)};};
                  return {owner:r('ownerFilter'), region:r('regionFilter'), cat:r('categoryFilter'), sort:r('sortFilter'),
                          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                          sortText: document.getElementById('sortFilter').options[document.getElementById('sortFilter').selectedIndex].text,
                          fab: getComputedStyle(document.getElementById('fabNew')).display};
                }""")
                same_row = geo["owner"]["y"] == geo["region"]["y"] == geo["cat"]["y"] == geo["sort"]["y"]
                print(f"· [{w}px] 한 줄={same_row} 폭={[geo['owner']['w'],geo['region']['w'],geo['cat']['w'],geo['sort']['w']]} "
                      f"넘침={geo['overflow']} +버튼={geo['fab']} 정렬표시='{geo['sortText']}'")
                results.append((f"{w}px 필터 한 줄", same_row))
                results.append((f"{w}px 가로넘침 없음", geo["overflow"] <= 0))
                results.append((f"{w}px + 버튼 표시", geo["fab"] == "grid"))
                await pg.screenshot(path=f"{OUT}/team-{label}1-filters.png")

                await pg.select_option("#regionFilter", "대전 서구")
                await pg.wait_for_timeout(250)
                results.append((f"{w}px 지역 필터 6곳", len(await cards(pg)) == 6))
                await pg.screenshot(path=f"{OUT}/team-{label}2-region.png")

                await pg.select_option("#regionFilter", "")
                await pg.select_option("#sortFilter", "next")
                await pg.wait_for_timeout(250)
                results.append((f"{w}px 연락일순", (await cards(pg))[0] == TEMP_NAME))
                await pg.screenshot(path=f"{OUT}/team-{label}3-next-sort.png")

                # 영업시간 뱃지 + 시트
                await pg.fill("#q", TEMP_NAME)
                await pg.wait_for_timeout(300)
                hb = await pg.evaluate("() => { const e=document.querySelector('.card .hours'); return e?e.textContent:''; }")
                results.append((f"{w}px 카드 영업시간 뱃지", hb.strip() == "⏰ 매일 10:00~22:00"))
                await pg.screenshot(path=f"{OUT}/team-{label}5-hours-badge.png")
                await pg.click(".card")
                await pg.wait_for_selector("#sheet.open")
                await pg.wait_for_timeout(800)
                await pg.screenshot(path=f"{OUT}/team-{label}4-status-sheet.png")
                await pg.click("#sheetClose")
                await ctx.close()
            await b.close()
    finally:
        api(f"leads/{lid}", "DELETE", token=tok)
        api("logout", "POST", token=tok)
        print(f"· 정리: 임시 업체 {lid} 삭제")

    print("\n== 결과")
    for name, ok in results:
        print(("  OK  " if ok else "  FAIL") + "  " + name)
    print("총", sum(1 for _, ok in results if ok), "/", len(results))


asyncio.run(main())
