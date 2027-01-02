// "Email me my plan" (2 Jan 2027, Yuval's choice): one line at the top of "Your plan is ready" that opens a
// small form in place, so the ticket list stays where it was. Two boxes, neither ticked beforehand.
// Server side, and what is kept: lib/plan-email.js.
(function(){
  const box=document.getElementById('mailPlan');if(!box)return;
  const q=s=>box.querySelector(s),open=q('.mail-open'),form=q('form'),say=q('.mail-say'),btn=q('form button'),remind=q('[name=remind]');
  const show=on=>{form.classList.toggle('hidden',!on);open.setAttribute('aria-expanded',String(on))};
  // A reminder needs at least four days' notice (remindOn in lib/plan-email.js).
  const early=()=>{const r=tripRanges();return !!r.length&&(Date.parse(r[0].start)-Date.parse(new Date().toISOString().slice(0,10)))/864e5>3};
  open.onclick=()=>{
    const on=form.classList.contains('hidden');
    if(on){remind.closest('label').classList.toggle('hidden',!early());if(!early())remind.checked=false;form.city.value=state.city;pick();say.textContent='';say.className='mail-say'}
    show(on);if(on)q('[name=email]').focus();
  };
  const city=q('.mail-city'),pick=()=>city.classList.toggle('hidden',!form.news.checked);
  form.news.onchange=pick;
  const tell=(text,ok)=>{say.textContent=text;say.className='mail-say '+(ok?'ok':'err')};
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const email=form.email.value.trim(),plan=planPayload();
    if(!/^\S+@\S+\.[a-z]{2,}$/i.test(email)){tell("That email address doesn't look right.");form.email.focus();return}
    if(!countPayload(plan)){tell('Choose at least one show first.');return}
    btn.disabled=true;tell('Sending…',true);
    try{
      const r=await fetch('/api/plan?email=1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,plan,remind:remind.checked,news:form.news.checked?form.city.value:'',website:form.website.value})});
      const d=await r.json().catch(()=>({}));
      if(!r.ok||!d.ok)throw new Error(d.error||'Sorry, the email could not be sent. Please try again.');
      const asked=[d.reminder?'reminder':'',form.news.checked?'updates':''].filter(Boolean).join(' and ')||'plan only';
      try{window.mtpTrack&&mtpTrack('plan_emailed',{show:asked})}catch(x){}
      tell(`Sent to ${email}. Not there in a few minutes? Look in your spam folder.`,true);
      form.reset();show(false);open.focus();
    }catch(err){tell(err instanceof TypeError?'No connection. Please try again.':err.message)}
    btn.disabled=false;
  });
})();
