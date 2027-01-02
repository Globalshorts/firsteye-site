// /team AI 무료 진단표 — 친근한 카톡 멘트 + 진단표 이미지(Canvas PNG) 저장(2027-01-03) — 화면(team/index.html)과 테스트가 같이 쓴다.
// - buildFriendlyKakaoCopy(a): 서버 crm_audit 이 내려준 a(team_view)로 '3초 만에 읽히는' 카톡 멘트를 조립한다(서버 변경 없음).
// - renderAuditCard(a): 순수 Canvas 2D 로 1000px 폭 모바일 세로 PNG 카드(번트 오렌지 #C84323 · 아이보리 #F7F3EA · 먹색 #1C1917 · Pretendard)를 그린다.
// - saveAuditImage(a, toast): toBlob → 공유 시트(navigator.canShare) 우선 → 다운로드 → iOS/실패 시 <img> 미리보기('길게 눌러 사진에 저장').
// 담는 것: 상호·동네·업종·측정일·질문·AI별 노출 여부·대신 추천된 곳·AI가 모르는 정보·한 줄 요약. 연락처·메모·주소 같은 개인 정보는 쓰지 않는다.
(function (root) {
  'use strict';

  var FONT = '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';
  var W = 1000;
  var COL = {
    bg: '#F7F3EA', card: '#FFFFFF', ink: '#1C1917', navy: '#2B1812', sub: '#63574F', muted: '#8A7A6E',
    brand: '#C84323', brandDeep: '#A9351A', brandSoft: '#FFF9F0', brandLine: '#E3B49E',
    line: '#E9E2D6', chip: '#FAF6EE', green: '#2B6A4C', red: '#9A3B34', redBg: '#FCEBEA', compBg: '#FBEDE4'
  };
  var ENGINE_DEFAULT = { chatgpt: 'ChatGPT', gemini: 'Gemini', perplexity: 'Perplexity' };

  function font(weight, size) { return weight + ' ' + size + 'px ' + FONT; }
  function textOr(v) { return v == null ? '' : String(v).trim(); }
  function unique(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) if (list[i] && out.indexOf(list[i]) < 0) out.push(list[i]);
    return out;
  }

  // 받침에 맞춰 조사를 고른다: josa('음악학원','이','가') → '이', josa('아도니스','이','가') → '가'
  function josa(word, withBatchim, withoutBatchim) {
    var s = textOr(word);
    // 끝에 닫는 괄호·따옴표가 붙으면 그 안의 마지막 글자로 받침을 본다: 'LYD(주)' → '주' → 가
    s = s.replace(/[\s)\]}’”"'」』】]+$/, '');
    if (!s) return withoutBatchim;
    var ch = s.charAt(s.length - 1);
    var code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) return ((code - 0xAC00) % 28) ? withBatchim : withoutBatchim;
    if (ch >= '0' && ch <= '9') return ('013678'.indexOf(ch) >= 0) ? withBatchim : withoutBatchim;
    if (/[A-Za-z]/.test(ch)) return ('LMNR'.indexOf(ch.toUpperCase()) >= 0) ? withBatchim : withoutBatchim;
    return withBatchim;
  }

  function fmtDate(value) {
    var m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? (m[1] + '.' + m[2] + '.' + m[3]) : '';
  }

  // a(team_view 응답) → 화면·카톡·이미지가 함께 쓰는 깔끔한 모델. 없는 항목은 빈 값으로 두고 지어내지 않는다.
  function buildCardModel(a) {
    a = a || {};
    var sm = a.summary || {};
    var per = sm.per_engine || {};
    var order = (sm.engines && sm.engines.length) ? sm.engines.slice() : Object.keys(per);
    var engines = [];
    for (var i = 0; i < order.length; i++) {
      var key = order[i], row = per[key];
      if (!row) continue;
      var q1 = row.q1 || {}, q2 = row.q2 || {};
      engines.push({
        key: key,
        label: textOr(row.label) || ENGINE_DEFAULT[key] || key,
        mentioned: !!q1.mentioned,
        rank: Number(q1.rank) || 0,
        listedAs: textOr(q1.listed_as),
        competitors: (q1.competitors || []).map(textOr).filter(Boolean),
        recognized: !!q2.recognized,
        summary: textOr(q2.summary),
        gaps: (q2.gaps || []).map(textOr).filter(Boolean)
      });
    }
    var ov = sm.overall || {};
    var name = textOr(a.name);
    var hood = textOr(a.neighborhood);
    var category = textOr(a.category);
    var queries = (a.queries || []).map(textOr).filter(Boolean);
    if (!queries.length) {
      if (hood && category) queries.push(hood + ' ' + category + ' 추천해줘');
      if (name) queries.push(name + ' 어떤 곳이야?');
    }
    var mentionedCount = (typeof ov.mentioned_count === 'number') ? ov.mentioned_count : engines.filter(function (e) { return e.mentioned; }).length;
    var engineCount = (typeof ov.engine_count === 'number') ? ov.engine_count : engines.length;
    if (!engineCount) engineCount = engines.length;
    var anyMentioned = (typeof ov.mentioned_any === 'boolean') ? ov.mentioned_any : mentionedCount > 0;
    var recognizedAny = (typeof ov.recognized_any === 'boolean') ? ov.recognized_any : engines.some(function (e) { return e.recognized; });
    var officialMissing = (typeof ov.official_missing === 'boolean') ? ov.official_missing : (anyMentioned && !recognizedAny);
    var competitors = (ov.competitors && ov.competitors.length) ? ov.competitors.slice() : [];
    engines.forEach(function (e) { competitors = competitors.concat(e.competitors); });
    competitors = unique(competitors.map(textOr)).slice(0, 3);
    var gaps = (ov.gaps || []).slice();
    engines.forEach(function (e) { gaps = gaps.concat(e.gaps); });
    gaps = unique(gaps.map(textOr)).slice(0, 5);
    return {
      name: name, neighborhood: hood, category: category,
      date: fmtDate(a.created_at || sm.measured_at || a.finished_at || ''),
      queries: queries,
      engines: engines,
      engineLabels: engines.map(function (e) { return e.label; }),
      mentionedCount: mentionedCount, engineCount: engineCount,
      anyMentioned: anyMentioned, allMentioned: engineCount > 0 && mentionedCount >= engineCount,
      recognizedAny: recognizedAny, officialMissing: officialMissing,
      competitors: competitors, gaps: gaps,
      shareUrl: textOr(a.share_url)
    };
  }

  // 카톡 멘트 — 사장님이 3초 만에 읽고 거부감 없이 누를 수 있게: 인사 + 한 줄 사실 + (선택) 아까운 한 줄 + 링크. 5줄 이하.
  // 영업/과장 문구·가격·복잡한 설명 금지. 링크(share_url)가 없으면 서버가 만든 기존 kakao_copy 로 폴백한다.
  function buildFriendlyKakaoCopy(a) {
    a = a || {};
    var m = buildCardModel(a);
    if (!m.name) return textOr(a.kakao_copy);
    var link = m.shareUrl;
    if (!link) return textOr(a.kakao_copy);
    var name = m.name;
    var q1 = m.queries[0] || '';
    var q2 = m.queries[1] || '';
    var comps = m.competitors.slice(0, 2).join('·');
    var subject = name + josa(name, '이', '가');
    var lines = ['안녕하세요, ' + name + ' 사장님!'];
    if (!m.anyMentioned) {
      lines.push('방금 AI(챗GPT 등)에 \'' + q1 + '\' 물어봤는데 ' + subject + ' 아직 안 잡히고 있더라고요 😅');
      if (comps) lines.push('(' + comps + ' 같은 곳만 먼저 뜨길래 아까워서 정리해 봤어요!)');
    } else if (m.allMentioned) {
      lines.push('방금 AI(챗GPT 등)에 \'' + q1 + '\' 물어봤는데 ' + subject + ' 잘 나오고 있더라고요 👍');
      if (!m.recognizedAny) lines.push('(그런데 \'' + q2 + '\'라고 물으면 AI가 아직 정보를 잘 못 찾더라고요)');
      else lines.push('(AI에 더 자주, 먼저 나오게 다듬을 포인트를 정리해 봤어요!)');
    } else {
      lines.push('방금 AI(챗GPT 등)에 \'' + q1 + '\' 물어봤는데 ' + subject + ' 나오는 AI도 있고 아직 빠지는 AI도 있더라고요');
      if (comps) lines.push('(' + comps + ' 같은 곳만 먼저 뜨길래 아까워서 정리해 봤어요!)');
    }
    lines.push('무료로 보실 수 있게 진단표 링크 남겨 드릴게요 👇');
    lines.push(link);
    return lines.join('\n');
  }

  // ---------------------------------------------------------------- Canvas 그리기
  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth) {
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!s) return [];
    var words = s.split(' ');
    var lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      var cand = cur ? cur + ' ' + w : w;
      if (ctx.measureText(cand).width <= maxWidth) { cur = cand; continue; }
      if (cur) { lines.push(cur); cur = ''; }
      if (ctx.measureText(w).width <= maxWidth) { cur = w; continue; }
      var part = '';
      for (var j = 0; j < w.length; j++) {
        var ch = w.charAt(j);
        if (part && ctx.measureText(part + ch).width > maxWidth) { lines.push(part); part = ch; }
        else part += ch;
      }
      cur = part;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function layout(scratch, a, m) {
    var X = 96, CW = 808, PANEL_X = 40, PANEL_W = 920, TOP = 40;
    var ops = [];
    var y = TOP + 54;

    function push(fn) { ops.push(fn); }
    function rect(x, yy, w, h, r, fill, stroke, lw, dash) {
      push(function (ctx) {
        roundRectPath(ctx, x, yy, w, h, r);
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) {
          ctx.save(); ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2;
          if (dash && ctx.setLineDash) ctx.setLineDash(dash);
          ctx.stroke(); ctx.restore();
        }
      });
    }
    function hline(x1, yy, x2, color, lw) {
      push(function (ctx) {
        ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = lw || 2;
        ctx.beginPath(); ctx.moveTo(x1, yy); ctx.lineTo(x2, yy); ctx.stroke(); ctx.restore();
      });
    }
    function circle(cx, cy, r, fill) {
      push(function (ctx) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); });
    }
    function text(str, x, baseY, size, weight, color, align, maxWidth) {
      push(function (ctx) {
        ctx.font = font(weight, size); ctx.fillStyle = color;
        ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic';
        if (maxWidth) ctx.fillText(str, x, baseY, maxWidth); else ctx.fillText(str, x, baseY);
        ctx.textAlign = 'left';
      });
    }
    // 네모 칸 안에 줄바꿈해서 그린다(밑줄 없음). 반환: {lines, height}
    function block(str, x, yTop, maxWidth, size, weight, color, lh, align) {
      scratch.font = font(weight, size);
      var lines = wrapLines(scratch, str, maxWidth);
      var base = yTop + Math.round(size * 0.86);
      for (var i = 0; i < lines.length; i++) text(lines[i], x, base + i * lh, size, weight, color, align);
      return { lines: lines, height: lines.length ? lines.length * lh : 0 };
    }
    // 둥근 꼬리표를 줄마다 흘려 그린다. 반환: 높이
    function chipsFlow(items, startY, o) {
      scratch.font = font(o.weight, o.size);
      var cx = X, cy = startY, chipH = o.size + o.padY * 2, gap = o.gap || 10;
      for (var i = 0; i < items.length; i++) {
        var tw = scratch.measureText(items[i]).width;
        var w = Math.min(CW, tw + o.padX * 2);
        if (cx > X && cx + w > X + CW) { cx = X; cy += chipH + gap; }
        rect(cx, cy, w, chipH, chipH / 2, o.bg);
        text(items[i], cx + o.padX, cy + chipH / 2 + o.size * 0.34, o.size, o.weight, o.color, 'left', w - o.padX * 2);
        cx += w + gap;
      }
      return (cy - startY) + chipH;
    }
    function sectionHeader(title, right, titleSize) {
      rect(X, y + 10, 26, 5, 2, COL.brand);
      var size = titleSize || 34;
      scratch.font = font(800, size);
      while (size > 25 && scratch.measureText(title).width > CW - 44) { size -= 2; scratch.font = font(800, size); }
      text(title, X + 40, y + 32, size, 800, COL.navy);
      if (right) text(right, X + CW, y + 30, 23, 600, COL.muted, 'right');
      y += 54;
    }

    // ── 상단: 브랜드 + 측정일
    scratch.font = font(800, 40);
    var amW = scratch.measureText('am').width;
    text('am', X, y + 36, 40, 800, COL.brand);
    text('에오메이트', X + amW + 12, y + 34, 34, 800, COL.navy);
    text('aeomate.kr', X + CW, y + 33, 26, 600, COL.muted, 'right');
    y += 62;
    hline(X, y, X + CW, COL.line, 2);
    y += 38;

    circle(X + 9, y + 17, 8, COL.brand);
    text('무료 AI 진단' + (m.date ? ' · ' + m.date + ' 측정' : ''), X + 28, y + 27, 27, 700, COL.brand);
    y += 46;

    var titleName = m.name || 'AI 검색';
    var fullTitle = titleName + ' AI 검색 진단';
    scratch.font = font(800, 58);
    var titleLines;
    if (scratch.measureText(fullTitle).width <= CW) titleLines = [fullTitle];
    else if (scratch.measureText(titleName).width <= CW) titleLines = [titleName, 'AI 검색 진단'];
    else titleLines = wrapLines(scratch, fullTitle, CW);
    for (var ti = 0; ti < titleLines.length; ti++) text(titleLines[ti], X, y + Math.round(58 * 0.86) + ti * 72, 58, 800, COL.ink);
    y += titleLines.length * 72 + 10;

    var meta = [m.name, m.neighborhood, m.category].filter(Boolean).join(' · ');
    if (meta) { var mb = block(meta, X, y, CW, 29, 600, COL.sub, 40); y += mb.height + 26; }
    else y += 16;

    // ── 질문·측정 요약(점선 박스)
    var infoX = X, infoW = CW, infoPad = 26, innerW = infoW - infoPad * 2;
    var infoY = y;
    var qline = m.queries.length ? ('질문 ' + m.queries.length + '개 · ' + m.queries.join(' / ')) : '';
    var mline = m.engineLabels.length ? ('측정 ' + m.engineLabels.join(' · ') + ' · AI ' + m.engineCount + '곳에 각 2개 질문') : '';
    scratch.font = font(700, 27);
    var qLines = qline ? wrapLines(scratch, qline, innerW) : [];
    var mLines = mline ? wrapLines(scratch, mline, innerW) : [];
    var infoContent = qLines.length * 40 + (qLines.length && mLines.length ? 6 : 0) + mLines.length * 40;
    var infoH = infoContent + infoPad * 2 - 8;
    if (infoContent > 0) {
      rect(infoX, infoY, infoW, infoH, 24, COL.brandSoft, COL.brandLine, 2, [10, 7]);
      var iy = infoY + infoPad - 4;
      for (var qi = 0; qi < qLines.length; qi++) text(qLines[qi], infoX + infoPad, iy + 23 + qi * 40, 27, 700, COL.navy);
      iy += qLines.length * 40 + (qLines.length && mLines.length ? 6 : 0);
      for (var mi = 0; mi < mLines.length; mi++) text(mLines[mi], infoX + infoPad, iy + 23 + mi * 40, 27, 700, COL.brandDeep);
      y = infoY + infoH + 40;
    } else y += 8;

    // ── ① AI 답변에 나온 횟수(번트 오렌지 히어로)
    sectionHeader('AI 답변에 ' + (m.name || '') + josa(m.name, '이', '가') + ' 나온 횟수', '');
    var rows = m.engines.length;
    var heroH = Math.max(190, 54 + Math.max(1, rows) * 46);
    var heroY = y;
    rect(X, heroY, CW, heroH, 28, COL.brand);
    text('AI ' + m.engineCount + '곳 중', X + 36, heroY + 54, 27, 700, 'rgba(255,255,255,0.88)');
    text(m.engineCount ? (m.mentionedCount + '/' + m.engineCount) : '–', X + 34, heroY + 156, 100, 800, '#FFFFFF');
    if (rows) {
      var rx1 = X + 340, rx2 = X + CW - 34;
      var rowStart = heroY + (heroH - rows * 46) / 2 + 34;
      for (var ei = 0; ei < rows; ei++) {
        var en = m.engines[ei], eb = rowStart + ei * 46;
        text(en.label, rx1, eb, 29, 700, '#FFFFFF');
        var st = en.mentioned ? (en.rank ? en.rank + '번째로 나옴' : '나옴') : '안 나옴';
        text(st, rx2, eb, 27, 600, en.mentioned ? '#FFFFFF' : 'rgba(255,255,255,0.80)', 'right');
      }
    }
    y = heroY + heroH + 44;

    // ── ② 물어본 질문 + AI별 결과
    sectionHeader('물어본 질문', m.engineLabels.join(' · '));
    var listed = unique(m.engines.map(function (e) { return e.listedAs; }));
    for (var q = 0; q < m.queries.length && q < 2; q++) {
      circle(X + 20, y + 22, 20, COL.brand);
      text(String(q + 1), X + 20, y + 31, 24, 800, '#FFFFFF', 'center');
      var qb = block('“' + m.queries[q] + '”', X + 56, y, CW - 56, 32, 700, COL.ink, 44);
      y += qb.height + 16;

      if (rows) {
        var cols = Math.min(rows, 3), gap = 12;
        var chipW = (CW - gap * (cols - 1)) / cols, chipH = 88;
        for (var ci = 0; ci < rows; ci++) {
          var eng = m.engines[ci];
          var col = ci % cols, row = Math.floor(ci / cols);
          var cx = X + col * (chipW + gap), cy = y + row * (chipH + gap);
          var ok = q === 0 ? eng.mentioned : eng.recognized;
          var okText = q === 0
            ? (eng.mentioned ? (eng.rank ? 'O · ' + eng.rank + '번째' : 'O · 나옴') : 'X · 안 나옴')
            : (eng.recognized ? 'O · 알고 있음' : 'X · 못 찾음');
          rect(cx, cy, chipW, chipH, 18, COL.chip, COL.line, 1.5);
          text(eng.label, cx + 18, cy + 32, 22, 600, COL.muted, 'left', chipW - 36);
          text(okText, cx + 18, cy + 68, 27, 800, ok ? COL.green : COL.red, 'left', chipW - 36);
        }
        var usedRows = Math.ceil(rows / cols);
        y += usedRows * chipH + (usedRows - 1) * gap;
      }

      if (q === 0) {
        if (listed.length) {
          y += 14;
          var lb = block('AI가 ‘' + listed.join(' · ') + '’ 이름으로 소개했어요', X, y, CW, 25, 600, COL.sub, 34);
          y += lb.height;
        }
        if (m.competitors.length) {
          y += 16;
          text('대신 추천된 곳', X, y + 22, 25, 700, COL.brandDeep);
          y += 36;
          y += chipsFlow(m.competitors, y, { size: 26, weight: 800, color: COL.brandDeep, bg: COL.compBg, padX: 18, padY: 11, gap: 10 });
        }
      } else {
        var intro = '';
        for (var si = 0; si < m.engines.length; si++) {
          if (m.engines[si].recognized && m.engines[si].summary) { intro = m.engines[si].summary; break; }
        }
        if (intro) {
          y += 14;
          var ib = block('AI 소개  “' + intro + '”', X, y, CW, 25, 600, COL.sub, 35);
          y += ib.height;
        }
        if (m.gaps.length) {
          y += 16;
          text('AI가 아직 모르는 정보', X, y + 22, 25, 700, COL.red);
          y += 36;
          y += chipsFlow(m.gaps, y, { size: 26, weight: 700, color: COL.red, bg: COL.redBg, padX: 18, padY: 11, gap: 10 });
        }
      }
      y += 30;
    }

    // ── 한 줄 요약
    y += 4;
    hline(X, y, X + CW, COL.line, 2);
    y += 34;
    var short = ((m.neighborhood ? m.neighborhood + ' ' : '') + (m.category || '')).trim();
    var vline;
    if (!m.anyMentioned) {
      vline = 'AI에 ‘' + (short || '우리 동네') + '’' + josa(short || '우리 동네', '을', '를') + ' 물으면 — 아직 ' + m.name + josa(m.name, '이', '가') + ' 안 나옴';
    } else if (m.officialMissing) {
      vline = 'AI 추천엔 나오지만 — 공식 정보는 아직 못 찾음';
    } else if (m.allMentioned) {
      vline = 'AI 추천에도 나오고 — AI가 ' + m.name + josa(m.name, '을', '를') + ' 알고 있음';
    } else {
      vline = 'AI에 따라 나오기도, 빠지기도 — 아직 다듬을 여지가 있음';
    }
    var vb = block(vline, X, y, CW, 36, 800, COL.ink, 50);
    y += vb.height + 26;
    hline(X, y, X + CW, COL.line, 2);
    y += 34;

    // ── 하단: 무료 진단 · 에오메이트(aeomate.kr) + 작은 각주
    text('에오메이트 · 무료 진단', X, y + 26, 27, 800, COL.brandDeep);
    text('aeomate.kr', X + CW, y + 25, 25, 600, COL.muted, 'right');
    y += 46;
    var notes = [];
    notes.push('※ ' + (m.date ? m.date + ' 측정 · ' : '') + '같은 질문에도 AI 답은 매번 달라질 수 있음');
    if (m.engineLabels.length) notes.push('※ ' + m.engineLabels.join(' · ') + '에 실제로 물어본 결과');
    for (var ni = 0; ni < notes.length; ni++) {
      var nb = block(notes[ni], X, y, CW, 22, 500, COL.muted, 32);
      y += nb.height;
    }
    y += 22;
    var panelBottom = y + 24 + 24;
    ops.unshift(function (ctx) {
      roundRectPath(ctx, PANEL_X, TOP, PANEL_W, panelBottom - TOP, 38);
      ctx.fillStyle = COL.card; ctx.fill();
      ctx.save(); ctx.strokeStyle = COL.line; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
    });
    return { height: panelBottom + 40, ops: ops };
  }

  function renderAuditCard(a) {
    var doc = root.document;
    if (!doc) throw new Error('document 없음');
    var scratch = doc.createElement('canvas').getContext('2d');
    var m = buildCardModel(a);
    var built = layout(scratch, a, m);
    var el = doc.createElement('canvas');
    el.width = W; el.height = built.height;
    var ctx = el.getContext('2d');
    ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, built.height);
    for (var i = 0; i < built.ops.length; i++) built.ops[i](ctx);
    return el;
  }

  // ---------------------------------------------------------------- 저장(공유 시트 → 다운로드 → 미리보기)
  function safeName(s) {
    return String(s || '').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'AI진단표';
  }

  function waitFonts(sample) {
    var doc = root.document;
    if (!doc || !doc.fonts || !doc.fonts.ready) return Promise.resolve();
    var jobs = [doc.fonts.ready && doc.fonts.ready.catch ? doc.fonts.ready.catch(function () {}) : Promise.resolve()];
    if (doc.fonts.load) {
      var specs = ['800 58px "Pretendard Variable"', '700 32px "Pretendard Variable"', '600 26px "Pretendard Variable"', '500 24px "Pretendard Variable"'];
      for (var i = 0; i < specs.length; i++) {
        try { jobs.push(doc.fonts.load(specs[i], sample).catch(function () {})); } catch (e) {}
      }
    }
    var all = Promise.all(jobs).catch(function () {});
    var timer = new Promise(function (res) { setTimeout(res, 2500); });
    return Promise.race([all, timer]);
  }

  function isIOS(nav) {
    var ua = String(nav.userAgent || '');
    return /iPad|iPhone|iPod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  }

  function showPreview(url, filename, notify) {
    var doc = root.document;
    if (!doc || !doc.body) { if (notify) notify('이미지를 저장하지 못했어요', true); return; }
    var old = doc.getElementById('auImgWrap');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var wrap = doc.createElement('div'); wrap.id = 'auImgWrap'; wrap.className = 'au-imgwrap';
    var box = doc.createElement('div'); box.className = 'au-imgbox';
    var p = doc.createElement('p'); p.textContent = '이미지를 길게 눌러 ‘사진에 저장’을 눌러 주세요';
    var small = doc.createElement('small'); small.textContent = '저장이 안 되면 화면을 캡처해도 좋아요. (' + filename + ')';
    var img = doc.createElement('img'); img.alt = 'AI 검색 무료 진단표'; img.src = url;
    var btn = doc.createElement('button'); btn.type = 'button'; btn.className = 'btn ghost'; btn.textContent = '닫기';
    function close() {
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      if (url && String(url).indexOf('blob:') === 0) {
        try { (root.URL || root.webkitURL).revokeObjectURL(url); } catch (e) {}
      }
    }
    btn.onclick = close;
    wrap.onclick = function (ev) { if (ev.target === wrap) close(); };
    box.appendChild(p); box.appendChild(img); box.appendChild(small); box.appendChild(btn);
    wrap.appendChild(box); doc.body.appendChild(wrap);
    if (notify) notify('이미지를 길게 눌러 저장해 주세요');
  }

  function fallbackDownloadOrPreview(blob, filename, notify) {
    var nav = root.navigator || {};
    var url = null;
    try { url = (root.URL || root.webkitURL).createObjectURL(blob); }
    catch (e) { showPreview('', filename, notify); return; }
    // iOS(특히 카톡·인스타 인앱 브라우저)는 <a download> 가 잘 안 먹는다 → 길게 눌러 저장 미리보기
    if (isIOS(nav)) { showPreview(url, filename, notify); return; }
    var ok = false;
    try {
      var link = root.document.createElement('a');
      if ('download' in link) {
        link.href = url; link.download = filename; link.rel = 'noopener';
        link.style.position = 'fixed'; link.style.left = '-9999px';
        root.document.body.appendChild(link);
        link.click();
        root.document.body.removeChild(link);
        ok = true;
      }
    } catch (e) { ok = false; }
    if (ok) {
      if (notify) notify('이미지를 저장했어요 (다운로드 폴더 확인)');
      setTimeout(function () { try { (root.URL || root.webkitURL).revokeObjectURL(url); } catch (e) {} }, 10000);
    } else {
      showPreview(url, filename, notify);
    }
  }

  function deliverImage(blob, filename, a, notify) {
    var nav = root.navigator || {};
    var file = null;
    try { file = new File([blob], filename, { type: 'image/png' }); } catch (e) {}
    var canShare = false;
    if (file && nav.share && typeof nav.canShare === 'function') {
      try { canShare = !!nav.canShare({ files: [file] }); } catch (e) { canShare = false; }
    }
    if (canShare) {
      return nav.share({ files: [file], title: (a.name || 'AI 진단표') }).then(function () {
        if (notify) notify('공유 창을 열었어요');
      }).catch(function (err) {
        if (err && err.name === 'AbortError') return; // 사용자가 닫은 것 — 조용히
        return fallbackDownloadOrPreview(blob, filename, notify);
      });
    }
    return fallbackDownloadOrPreview(blob, filename, notify);
  }

  // a(진단 데이터) → PNG 파일을 만들어 저장/공유한다. 끝나면 Promise resolve.
  function saveAuditImage(a, toast) {
    var notify = typeof toast === 'function' ? toast : function () {};
    if (!a) return Promise.resolve();
    if (saveAuditImage._busy) return Promise.resolve();
    saveAuditImage._busy = true;
    var sample = [a.name, a.neighborhood, a.category, a.queries && a.queries.join(' '), '무료 AI 진단 에오메이트 0123456789'].join(' ');
    return waitFonts(sample).then(function () {
      var canvas = renderAuditCard(a);
      return new Promise(function (resolve, reject) {
        if (!canvas.toBlob) { reject(new Error('toBlob 없음')); return; }
        canvas.toBlob(function (blob) { blob ? resolve(blob) : reject(new Error('빈 이미지')); }, 'image/png');
      });
    }).then(function (blob) {
      var filename = safeName(a.name) + '-AI진단표.png';
      return deliverImage(blob, filename, a, notify);
    }).catch(function () {
      notify('이미지를 만들지 못했어요. 다시 시도해 주세요', true);
    }).then(function () { saveAuditImage._busy = false; });
  }

  var api = {
    WIDTH: W,
    buildCardModel: buildCardModel,
    buildFriendlyKakaoCopy: buildFriendlyKakaoCopy,
    renderAuditCard: renderAuditCard,
    saveAuditImage: saveAuditImage,
    _josa: josa,
    _wrap: wrapLines
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TeamAuditImage = api;
})(typeof window !== 'undefined' ? window : this);
