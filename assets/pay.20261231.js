/* 에오메이트 결제 — /pricing 정가 바로 결제와 /pay 개별 결제 링크가 함께 씁니다.
   금액은 서버(/api/pay/order)가 정해 돌려준 값만 결제창에 넘깁니다. 이 파일은 금액을 계산하지 않습니다.
   캐시가 1년이라 고칠 때는 파일 이름의 날짜를 바꿉니다. */
(function(){
  var TEL='<a href="tel:+821049153066">010-4915-3066</a>';
  function post(url,data){
    return fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
      .then(function(r){return r.json().catch(function(){return {ok:false};});});
  }
  // 주문을 만들고 토스페이먼츠 결제창을 연다. 성공·실패는 /pay/success · /pay/fail 로 돌아온다.
  function startPayment(payload){
    return post('/api/pay/order',payload).then(function(o){
      if(!o||!o.ok){var e=new Error((o&&o.error)||'주문을 만들지 못했습니다.');e.code=o&&o.code;throw e;}
      if(typeof window.TossPayments!=='function')throw new Error('결제창을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
      var req={
        method:'CARD',
        amount:{currency:'KRW',value:o.amount},
        orderId:o.orderId,
        orderName:o.orderName,
        successUrl:location.origin+'/pay/success',
        failUrl:location.origin+'/pay/fail',
        card:{flowMode:'DEFAULT',useEscrow:false,useCardPoint:false,useAppCardOnly:false}
      };
      if(o.customerName)req.customerName=o.customerName;
      if(o.customerPhone&&o.customerPhone.length>=8)req.customerMobilePhone=o.customerPhone;
      return window.TossPayments(o.clientKey).payment({customerKey:o.customerKey}).requestPayment(req);
    });
  }
  window.AeomatePay={start:startPayment};

  // ---- /pricing: 라이트 첫 달 바로 결제 ----
  var form=document.getElementById('payForm'),msg=document.getElementById('payMsg'),btn=document.getElementById('payBtn');
  if(!form)return;
  var label=btn.textContent;
  form.addEventListener('submit',function(e){
    e.preventDefault();
    msg.className='form-msg';msg.textContent='';
    var company=form.company.value.trim(),phone=form.phone.value.trim();
    if(!company||phone.replace(/\D/g,'').length<8){
      msg.className='form-msg err';msg.textContent='업체명과 연락처를 적어 주세요.';
      (!company?form.company:form.phone).focus();return;
    }
    if(!form.agree1.checked||!form.agree2.checked){
      msg.className='form-msg err';msg.textContent='약관·환불 정책과 개인정보 수집·이용에 동의해 주세요.';
      (!form.agree1.checked?form.agree1:form.agree2).focus();return;
    }
    btn.disabled=true;btn.textContent='결제창 여는 중…';
    startPayment({product:form.getAttribute('data-product'),company:company,phone:phone,agree:true})
      .catch(function(err){
        // 결제창에서 닫기를 누른 경우에는 조용히 되돌린다
        if(err&&(err.code==='USER_CANCEL'||err.code==='PAY_PROCESS_CANCELED'))return;
        msg.className='form-msg err';
        msg.innerHTML=(err&&err.code==='PAY_NOT_READY')
          ?'지금은 온라인 결제를 준비하고 있습니다. '+TEL+'로 전화나 문자를 주시면 바로 안내해 드리겠습니다.'
          :((err&&err.message)?String(err.message).replace(/[<>&]/g,''):'결제를 시작하지 못했습니다.')+' 문제가 계속되면 '+TEL+'로 연락해 주세요.';
      })
      .then(function(){btn.disabled=false;btn.textContent=label;});
  });
})();
