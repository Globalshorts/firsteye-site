/* 에오메이트 공용 스크립트 — 메뉴·탭·질문 복사·무료 진단 폼. 캐시가 1년이라 고칠 때는 파일 이름의 날짜를 바꿉니다. */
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
