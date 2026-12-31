/* 에오메이트 공용 스크립트 — 메뉴·탭·질문 복사·무료 진단 폼 + 섹션 스태킹 시트 · 스크롤 등장 모션 · 카운트업 엔진(2026-12-31d). 캐시가 1년이라 고칠 때는 파일 이름의 날짜를 바꿉니다. */
(function(){
  var burger=document.getElementById('burger'),menu=document.getElementById('menu');
  if(burger&&menu){
    burger.addEventListener('click',function(){
      var open=menu.classList.toggle('open');
      burger.setAttribute('aria-expanded',open?'true':'false');
      burger.setAttribute('aria-label',open?'메뉴 닫기':'메뉴 열기');
    });
    menu.addEventListener('click',function(e){
      if(e.target.tagName==='A'){menu.classList.remove('open');burger.setAttribute('aria-expanded','false');}
    });
  }

  // 탭(히어로 AI 목업 · 업종별 예시) — 2026-12-21
  document.querySelectorAll('[data-tabs]').forEach(function(list){
    var tabs=[].slice.call(list.querySelectorAll('[role="tab"]'));
    function pick(tab){
      tabs.forEach(function(t){
        var on=t===tab;
        t.setAttribute('aria-selected',on?'true':'false');
        t.tabIndex=on?0:-1;
        var p=document.getElementById(t.getAttribute('aria-controls'));
        if(p)p.hidden=!on;
      });
      // 탭 내용 높이가 바뀌면 히어로 섹션 높이도 변한다 → 스태킹 높이 다시 실측
      try{document.dispatchEvent(new CustomEvent('aeomate:layout'));}catch(err){}
    }
    tabs.forEach(function(t,i){
      t.tabIndex=t.getAttribute('aria-selected')==='true'?0:-1;
      t.addEventListener('click',function(){pick(t);});
      t.addEventListener('keydown',function(ev){
        if(ev.key!=='ArrowRight'&&ev.key!=='ArrowLeft')return;
        var n=tabs[(i+(ev.key==='ArrowRight'?1:tabs.length-1))%tabs.length];
        pick(n);n.focus();
      });
    });
  });
  // 도입 전·후 모바일 전환 스위치 — 2026-12-21
  var baSwitch=document.querySelector('.ba-switch'),baGrid=document.querySelector('.ba-grid');
  if(baSwitch&&baGrid){
    var baBtns=[].slice.call(baSwitch.querySelectorAll('[data-ba]'));
    baBtns.forEach(function(b){
      b.addEventListener('click',function(){
        var v=b.getAttribute('data-ba');
        baGrid.setAttribute('data-ba-state',v);
        baBtns.forEach(function(x){x.setAttribute('aria-pressed',x===b?'true':'false');});
      });
    });
  }
  // 업종별 예시: 모바일에서 나머지 2개 더 보기/접기
  [].slice.call(document.querySelectorAll('.ex-more')).forEach(function(b){
    b.addEventListener('click',function(){
      var box=b.parentNode;while(box&&!(box.classList&&box.classList.contains('ex-tablebox')))box=box.parentNode;
      if(!box)return;
      var open=box.classList.toggle('open');
      b.setAttribute('aria-expanded',open?'true':'false');
      b.textContent=open?'접기 ↑':'나머지 2개 더 보기 ↓';
    });
  });
  // 질문 복사
  var tryBtn=document.getElementById('tryCopy'),tryQ=document.getElementById('tryQ');
  if(tryBtn&&tryQ){
    tryBtn.addEventListener('click',function(){
      var text=tryQ.textContent.trim();
      function done(ok){tryBtn.textContent=ok?'복사했어요 ✓':'길게 눌러 복사해 주세요';setTimeout(function(){tryBtn.textContent='질문 복사';},2200);}
      function fallback(){
        var t=document.createElement('textarea');t.value=text;t.setAttribute('readonly','');t.style.position='fixed';t.style.opacity='0';
        document.body.appendChild(t);t.select();var ok=false;try{ok=document.execCommand('copy');}catch(err){}
        document.body.removeChild(t);done(ok);
      }
      if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(text).then(function(){done(true);},fallback);}else{fallback();}
    });
  }

  // (2026-12-31) 스크롤 등장 모션 + 카운트업 엔진 — 라이브러리 없이 IntersectionObserver만 사용 =====
  //  · 2026-12-31d: 홈의 가격·작은 숫자에는 data-count 를 쓰지 않는다(정적 텍스트).
  //    카운트업 엔진은 그대로 남겨 둔다 — 앞으로 검증된 중요 수치(%)에 data-count 만 붙이면 바로 돌아간다.
  //  · JS가 html.js-motion을 붙일 수 있을 때만 .rv 요소를 잠시 숨겨 두고, 화면에 들어오면 한 번만(once) 올려 보여 준다.
  //  · JS 오류 · 옵저버 미지원 · prefers-reduced-motion:reduce 이면 아무것도 하지 않는다 → HTML에 적힌 그대로 보인다.
  (function(){
    var root=document.documentElement,IO=window.IntersectionObserver;
    if(!IO)return;
    var reduce=false;
    try{reduce=!!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);}catch(err){}
    if(reduce)return;
    try{
      var RV='.sec-head,.band li,.terms > div,.def-note,.sec-more,.cards > .card,.price-sum > li,.cta-row,.tl > .tl-step,.steps > .step,.qa-list > .qa,.plans > .plan,.sum3 > div,.result-grid > *,.ex-grid > *,.ba-grid > *,.form-card,.inq-list > li,.contact-box,.tryit,.qtable-box,.report,.live-panel,.pay-box,.pay-card';
      var vh=window.innerHeight||800;
      [].slice.call(document.querySelectorAll(RV)).forEach(function(el){
        if(el.closest&&el.closest('.hero'))return;         // 히어로는 CSS 입장 애니메이션으로 바로(스크롤 대상 아님)
        if(!el.getClientRects().length)return;              // 숨긴 탭·전환 패널 안은 건드리지 않는다 → 나중에 그대로 보임
        if(el.getBoundingClientRect().top<vh*0.9)return;    // 첫 화면에 이미 보이는 것은 기다리게 하지 않는다
        for(var p=el.parentNode;p&&p!==document;p=p.parentNode){
          if(p.nodeType===1&&p.matches&&p.matches(RV))return;  // 부모가 이미 모션 대상이면 겹치지 않게 제외
        }
        el.classList.add('rv');
      });
      var rv=[].slice.call(document.querySelectorAll('.rv'));
      if(rv.length){
        root.classList.add('js-motion');
        var io=new IO(function(entries){
          var groups=[];
          entries.forEach(function(en){
            if(!en.isIntersecting)return;
            io.unobserve(en.target);
            var p=en.target.parentNode,g=null,i;
            for(i=0;i<groups.length;i++){if(groups[i].p===p){g=groups[i];break;}}
            if(!g){g={p:p,els:[]};groups.push(g);}
            g.els.push(en.target);
          });
          groups.forEach(function(g){
            g.els.forEach(function(el,i){
              var d=Math.min(i,6)*90;                        // 카드 스태거 90ms 간격
              if(d)el.style.transitionDelay=d+'ms';
              el.classList.add('in');
              setTimeout(function(){el.classList.remove('rv','in');el.style.transitionDelay='';},d+760);
            });
          });
        },{rootMargin:'0px 0px -8% 0px',threshold:0.08});
        rv.forEach(function(el){io.observe(el);});
      }

      // 카운트업 — HTML에 이미 적힌 최종값(data-text)을 기억해 두고, 화면에 들어올 때만 0부터 올린다.
      var raf=window.requestAnimationFrame;
      var cs=[].slice.call(document.querySelectorAll('[data-count]'));
      if(raf&&cs.length){
        var fmt=function(n){try{return Number(n).toLocaleString('ko-KR');}catch(err){return String(n);}};
        var run=function(el){
          var end=parseFloat(el.getAttribute('data-count'));
          var orig=el.getAttribute('data-text');
          if(!isFinite(end)||orig===null)return;
          var dur=end>=1000?1000:800,t0=null;
          raf(function step(ts){
            if(t0===null)t0=ts;
            var p=Math.min(1,(ts-t0)/dur),e=1-Math.pow(1-p,3);
            el.textContent=p<1?fmt(Math.round(end*e)):orig;
            if(p<1)raf(step);
          });
        };
        var cio=new IO(function(entries){
          entries.forEach(function(en){
            if(!en.isIntersecting)return;
            cio.unobserve(en.target);
            setTimeout(function(){run(en.target);},180);
          });
        },{threshold:0.5});
        cs.forEach(function(el){
          el.setAttribute('data-text',el.textContent);
          if(el.getBoundingClientRect().top>=vh*0.9)cio.observe(el);    // 첫 화면 것은 처음부터 최종값
        });
      }
    }catch(err){
      root.classList.remove('js-motion');
      [].slice.call(document.querySelectorAll('.rv')).forEach(function(el){el.classList.remove('rv','in');el.style.transitionDelay='';});
    }
  })();

  // ===== (2026-12-31d) 홈 섹션 스태킹 시트 — 다음 섹션이 이전 섹션 위로 카드처럼 올라온다 =====
  //  · main > section.sheet 가 sticky 로 고정된다. 고정 위치(--stack-top)는 섹션 높이를 실측해 정한다.
  //    - 짧은 섹션(높이 ≤ innerHeight - 헤더 - 하단바): 헤더 바로 아래(top: 헤더 높이)에 붙고 다음 섹션이 덮는다.
  //    - 긴 섹션: top = innerHeight - 하단바 - 섹션높이(음수) → 끝까지 다 읽은 뒤에야 바닥에 고정되고, 다음 섹션이 덮고 올라온다.
  //  · 다음 섹션이 덮기 시작한 만큼(--stack-p 0→1) 덮이는 섹션에만 옅은 어둠·미세한 축소를 준다(CSS).
  //  · prefers-reduced-motion:reduce → 겹침 시트(sticky)는 그대로, 축소·딤(js-stack-motion)만 끈다.
  //  · JS가 없거나 오류가 나면 html.js-stack 이 없어 그냥 보통 흐름대로 전부 보인다(숨기는 내용 0).
  (function(){
    var root=document.documentElement;
    var main=document.querySelector('main');
    if(!main)return;
    var secs=[].slice.call(main.children).filter(function(el){return el.tagName==='SECTION'&&el.classList.contains('sheet');});
    if(secs.length<2)return;                             // 홈이 아니면 아무것도 하지 않는다
    var nav=document.querySelector('.nav'),mbar=document.querySelector('.mbar'),footer=document.querySelector('footer');
    var reduce=false;
    try{reduce=!!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);}catch(err){}
    var raf=window.requestAnimationFrame||function(f){return setTimeout(f,16);};
    var headerH=0,span=1,scrollPending=false,resizePending=false;
    root.classList.add('js-stack');
    if(!reduce)root.classList.add('js-stack-motion');

    function dim(){
      if(reduce)return;
      var vh=window.innerHeight||root.clientHeight||800;
      for(var i=0;i<secs.length;i++){
        var next=secs[i+1]||footer,p=0;
        if(next){
          var t=next.getBoundingClientRect().top;
          p=(vh-t)/span;
          if(!(p>0))p=0;else if(p>1)p=1;
        }
        secs[i].style.setProperty('--stack-p',p.toFixed(3));
      }
    }
    function measure(){
      resizePending=false;
      var vh=window.innerHeight||root.clientHeight||800;
      headerH=nav?Math.round(nav.getBoundingClientRect().height):0;
      var barH=0;
      if(mbar){
        var cs=window.getComputedStyle(mbar);
        if(cs.display!=='none'&&cs.position==='fixed')barH=Math.round(mbar.getBoundingClientRect().height);
      }
      root.style.setProperty('--header-h',headerH+'px');
      span=Math.max(1,vh-headerH);
      for(var i=0;i<secs.length;i++){
        var h=secs[i].offsetHeight;
        if(h<=vh-headerH-barH)secs[i].style.setProperty('--stack-top',headerH+'px');
        else secs[i].style.setProperty('--stack-top',Math.round(vh-barH-h)+'px');
      }
      dim();
    }
    function onScroll(){
      if(scrollPending)return;scrollPending=true;
      raf(function(){scrollPending=false;dim();});
    }
    function onResize(){
      if(resizePending)return;resizePending=true;
      raf(measure);
    }
    window.addEventListener('scroll',onScroll,{passive:true});
    window.addEventListener('resize',onResize,{passive:true});
    window.addEventListener('orientationchange',onResize);
    window.addEventListener('load',measure);
    if(document.fonts&&document.fonts.ready&&document.fonts.ready.then)document.fonts.ready.then(measure,function(){});
    document.addEventListener('aeomate:layout',measure);
    if(window.ResizeObserver){
      var ro=new ResizeObserver(onResize);
      ro.observe(main);
      secs.forEach(function(s){ro.observe(s);});
      if(nav)ro.observe(nav);
    }
    measure();
  })();

  // (2026-12-31) 독립 페이지 분리 — 구획 이동은 각 페이지 주소로 한다
  var planSel=document.getElementById('f-plan');
  // 요금 카드의 '○○로 상담 신청'은 /inquiry?plan=○○ 로 넘어온다 — 관심 플랜을 미리 골라 둔다
  var wantPlan='';try{wantPlan=new URLSearchParams(location.search).get('plan')||'';}catch(err){}
  if(planSel&&wantPlan){for(var i=0;i<planSel.options.length;i++){if(planSel.options[i].value===wantPlan){planSel.selectedIndex=i;break;}}}

  var form=document.getElementById('inquiryForm'),msg=document.getElementById('formMsg'),btn=document.getElementById('submitBtn');
  if(!form)return;
  var TEL='<a href="tel:+821049153066">010-4915-3066</a>';
  form.addEventListener('submit',function(e){
    e.preventDefault();
    msg.className='form-msg';
    var company=form.company.value.trim(),industry=form.industry.value.trim(),phone=form.phone.value.trim();
    if(!company||!industry||!phone){
      msg.className='form-msg err';
      msg.textContent='업체명, 업종·지역, 연락처를 모두 적어주세요.';
      (!company?form.company:!industry?form.industry:form.phone).focus();
      return;
    }
    if(!form.agree.checked){
      msg.className='form-msg err';
      msg.textContent='개인정보 수집·이용에 동의해 주세요.';
      form.agree.focus();
      return;
    }
    var data={company:company,industry:industry,phone:phone,plan:form.plan.value,memo:form.memo.value.trim(),website:form.website.value,path:location.pathname};
    btn.disabled=true;btn.textContent='보내는 중…';
    fetch(form.action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
      .then(function(r){return r.json().catch(function(){return {ok:r.ok};});})
      .then(function(j){
        if(!j||!j.ok)throw new Error('not ok');
        form.reset();
        msg.className='form-msg ok';
        msg.innerHTML='신청이 접수되었습니다. 확인 후 영업일 기준 1일 안에 연락드리겠습니다. 급하시면 '+TEL+'로 문자 주세요.';
      })
      .catch(function(){
        msg.className='form-msg err';
        msg.innerHTML='지금은 자동 접수를 받지 못했습니다. '+TEL+'로 전화나 문자를 주시면 바로 확인해 드리겠습니다.';
      })
      .finally(function(){btn.disabled=false;btn.textContent='무료 AI 진단 신청하기';});
  });
})();
