// "Make it a gift" (2026-11-28, Yuval: Christmas push #5).
// A printable card for giving a theatre trip. The site sells nothing: the giver buys the tickets
// from the seller (Ticketmaster / SeatPlan, through the usual buttons), marks the shows as booked,
// and prints this card to wrap. The card says what they're seeing; it is not a ticket.
// Two kinds of card:
//  - "trip": the booked shows (date, time, theatre, finish time, seat if known), no buy links;
//  - "iou": a promise ("two West End shows, we'll pick the dates together"), for a giver who
//    hasn't chosen dates yet.
// Inlined by patch-gift-card.mjs after booking-checklist.js, so it can use the planner globals
// (state, choices, fmt, esc, save, cleanShowTitle, resolveVenueAndAddress, partLabel, mhGuideEntry,
// mhIcs, mhOpenLeave, mhRenderBookList...).
(function(){
  const SESSIONS=['morning','matinee','early','evening','late'];
  const SESSION_LABEL={morning:'Morning',matinee:'Matinee',early:'Early evening',evening:'Evening',late:'Late'};
  const MAX_MSG=240;
  const form={mode:'trip',to:'',from:'',message:'',iou:'',when:'',include:{}};

  const cityName=()=>state.city==='london'?'the West End':'Broadway';
  const cityShort=()=>state.city==='london'?'West End':'Broadway';
  function isBooked(c){return !!(c&&(c.booked||c.bookingReference))}
  function title(c){return typeof cleanShowTitle==='function'?cleanShowTitle(c.name):c.name}
  function venueOf(c){
    try{if(typeof resolveVenueAndAddress==='function')return resolveVenueAndAddress(c).venue||''}catch(e){}
    try{return c.venue||showMeta(c.name).venue||''}catch(e){return c.venue||''}
  }
  function partOf(c,d){try{return typeof partLabel==='function'?partLabel(c.name,c.time,d):''}catch(e){return ''}}
  function endsAbout(c,d){
    try{
      const g=typeof window.mhGuideEntry==='function'?window.mhGuideEntry(c.name):null;
      const mins=window.mhIcs&&g&&g.runtime?window.mhIcs.runtimeMinutes(g.runtime,partOf(c,d)):0;
      const m=/^(\d{1,2}):(\d{2})$/.exec(c.time||'');
      if(!mins||!m)return '';
      const t=(+m[1])*60+(+m[2])+mins;
      return String(Math.floor(t/60)%24).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
    }catch(e){return ''}
  }
  function key(d,s){return d+'|'+s}
  function rows(){
    const out=[];const all=(typeof choices==='function'?choices():null)||{};
    const inTrip=d=>typeof isTripDate==='function'?isTripDate(d):(d>=state.start&&d<=state.end);
    for(const d of Object.keys(all).sort())if(inTrip(d))for(const s of SESSIONS){const c=all[d]?.[s];if(c&&c.name)out.push({d,s,c})}
    return out;
  }
  function included(list){return list.filter(r=>form.include[key(r.d,r.s)])}

  // ---- The card itself (used for the preview and for printing) ----
  // The giver's words: first letter capitalised so short entries ("happy christmas") look finished.
  function cap(t){return t?t.charAt(0).toUpperCase()+t.slice(1):t}
  function cardHtml(){
    const to=form.to.trim(),from=form.from.trim(),msg=cap(form.message.trim());
    let h=`<div class="gift-card gift-${form.mode}">`;
    h+=`<div class="gc-top"><span class="gc-bow" aria-hidden="true">🎁</span>${to?`<div class="gc-to">For ${esc(to)}</div>`:''}`;
    if(form.mode==='trip'){
      h+=`<div class="gc-head">You're going to ${esc(cityName())}!</div></div><div class="gc-body">`;
      if(msg)h+=`<p class="gc-msg">${esc(msg)}</p>`;
      const list=included(rows());
      h+='<ol class="gc-shows">';
      for(const {d,s,c} of list){
        const part=partOf(c,d),end=endsAbout(c,d),venue=venueOf(c);
        h+=`<li><div class="gc-when">${esc(fmt(d,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))}<br>${esc(SESSION_LABEL[s]||'')} ${esc(c.time||'')}</div><div class="gc-show">${esc(title(c))}${part?` <span class="gc-part">${esc(part)}</span>`:''}</div><div class="gc-detail">${venue?esc(venue):''}${end?`${venue?' · ':''}ends about ${esc(end)}`:''}${c.seat?` · Seat ${esc(c.seat)}`:''}</div></li>`;
      }
      h+='</ol>';
      h+=`<p class="gc-note">This card is not a ticket. The tickets come from the ticket seller (by email or in the seller's app): bring those to the theatre.</p></div>`;
    }else{
      const what=cap(form.iou.trim())||`Two ${cityShort()} shows, and we'll pick the dates together`;
      h+=`<div class="gc-head">A theatre trip to ${esc(cityName())}</div></div><div class="gc-body">`;
      h+=`<div class="gc-iou">${esc(what)}</div>`;
      if(form.when.trim())h+=`<div class="gc-iou-when"><span class="gc-label">When</span> ${esc(cap(form.when.trim()))}</div>`;
      if(msg)h+=`<p class="gc-msg">${esc(msg)}</p>`;
      h+=`<p class="gc-note">This card is a promise, not a ticket. We'll choose the shows and dates together and book the tickets from the ticket seller. Plan it with us at musicaltripplanner.com.</p></div>`;
    }
    h+=`<div class="gc-foot">${from?`<span class="gc-from">With love from ${esc(from)}</span>`:'<span></span>'}<span class="gc-brand">Planned with musicaltripplanner.com</span></div></div>`;
    return h;
  }

  // ---- The dialog ----
  function ensureOverlay(){
    let o=document.getElementById('giftOverlay');if(o)return o;
    o=document.createElement('div');o.id='giftOverlay';o.className='overlay hidden';
    o.innerHTML=`<div class="modal gift-modal" role="dialog" aria-modal="true" aria-labelledby="giftTitle">
<h2 id="giftTitle">Give this trip as a gift</h2>
<div class="gift-how"><b>How it works</b><ol>
<li><b>Buy the tickets from the ticket seller</b> (Ticketmaster or SeatPlan). Musical Trip Planner doesn't sell tickets: you pay the seller, and the seller sends the tickets to you.</li>
<li><b>Mark each show as booked</b> in your list.</li>
<li><b>Print this card and wrap it.</b> It shows what they're going to see. It is not a ticket, so keep the seller's tickets safe for the day.</li></ol></div>
<fieldset class="gift-modes"><legend>Which card?</legend>
<label><input type="radio" name="giftMode" value="trip"> <span><b>The shows are booked</b><br><small>A card with the shows, dates and theatres</small></span></label>
<label><input type="radio" name="giftMode" value="iou"> <span><b>Dates not chosen yet</b><br><small>A promise card: "a trip to see two shows, we'll pick the dates together"</small></span></label>
</fieldset>
<div id="giftTrip" class="gift-section"><h3>Shows on the card</h3><div id="giftShows"></div></div>
<div id="giftIou" class="gift-section hidden"><h3>The promise</h3>
<div class="field"><label for="giftIouText">What you're giving</label><input id="giftIouText" maxlength="90" placeholder=""></div>
<div class="field"><label for="giftWhen">When (optional)</label><input id="giftWhen" maxlength="60" placeholder="e.g. Spring 2027, or your birthday weekend"></div></div>
<div class="gift-section"><h3>Your words</h3>
<div class="gift-names"><div class="field"><label for="giftTo">For (optional)</label><input id="giftTo" maxlength="40" placeholder="e.g. Mum"></div>
<div class="field"><label for="giftFrom">From (optional)</label><input id="giftFrom" maxlength="40" placeholder="e.g. Dan"></div></div>
<div class="field"><label for="giftMsg">Message (optional)</label><textarea id="giftMsg" rows="3" maxlength="${MAX_MSG}" placeholder="Happy Christmas! Two shows, one weekend, just us."></textarea></div></div>
<h3>Your card</h3><div id="giftPreview" class="gift-preview" aria-live="polite"></div>
<p id="giftWarn" class="gift-warn hidden"></p>
<p class="small">The card opens in your browser's print window. Print it, or choose <b>Save as PDF</b> there to keep a file.</p>
<div class="actions"><button type="button" id="giftClose">Close</button><button type="button" id="giftPrint" class="primary">Print or save the card</button></div>
</div>`;
    document.body.appendChild(o);
    o.addEventListener('click',e=>{if(e.target===o)close()});
    o.querySelector('#giftClose').onclick=close;
    o.querySelector('#giftPrint').onclick=printCard;
    o.querySelectorAll('input[name="giftMode"]').forEach(r=>r.addEventListener('change',()=>{form.mode=r.value;render()}));
    const bind=(id,k)=>{const el=o.querySelector('#'+id);el.addEventListener('input',()=>{form[k]=el.value;renderPreview()})};
    bind('giftTo','to');bind('giftFrom','from');bind('giftMsg','message');bind('giftIouText','iou');bind('giftWhen','when');
    return o;
  }
  function close(){const o=document.getElementById('giftOverlay');if(o)o.classList.add('hidden')}

  function renderShows(){
    const box=document.getElementById('giftShows');if(!box)return;
    const list=rows();
    if(!list.length){box.innerHTML='<p class="small">No shows are chosen for this trip yet. Choose them in the planner, or make a promise card instead.</p>';return}
    const booked=list.filter(r=>isBooked(r.c)).length;
    let h=booked?'':'<p class="gift-none"><b>None of these shows is marked as booked yet.</b> Book the tickets first (the buttons below go to the ticket seller), then mark them as booked. Or make a promise card instead.</p>';
    h+='<ul class="gift-shows">';
    for(const {d,s,c} of list){
      const k=key(d,s),on=!!form.include[k],b=isBooked(c);
      h+=`<li class="${b?'booked':'not-booked'}"><label><input type="checkbox" data-k="${esc(k)}"${on?' checked':''}> <span><span class="gift-show-when">${esc(fmt(d,{weekday:'short',day:'numeric',month:'short'}))} · ${esc(c.time||'')}</span> <b>${esc(title(c))}</b></span></label>`;
      h+=b?'<span class="gift-status ok">✓ Booked</span>':`<span class="gift-status no">Not booked yet</span><button type="button" class="gift-book" data-d="${esc(d)}" data-s="${esc(s)}">Book it first ↗</button><button type="button" class="gift-mark" data-d="${esc(d)}" data-s="${esc(s)}">I've booked it</button>`;
      h+='</li>';
    }
    h+='</ul>';
    box.innerHTML=h;
    box.querySelectorAll('input[type=checkbox]').forEach(cb=>cb.addEventListener('change',()=>{form.include[cb.dataset.k]=cb.checked;renderPreview()}));
    box.querySelectorAll('.gift-book').forEach(b=>b.onclick=()=>{if(typeof window.mhOpenLeave==='function')window.mhOpenLeave(b.dataset.d,b.dataset.s,null)});
    box.querySelectorAll('.gift-mark').forEach(b=>b.onclick=()=>{
      const c=choices()?.[b.dataset.d]?.[b.dataset.s];if(!c)return;
      c.booked=true;try{save()}catch(e){}
      form.include[key(b.dataset.d,b.dataset.s)]=true;
      try{window.mhRenderBookList&&window.mhRenderBookList()}catch(e){}
      try{window.mtpTrack&&mtpTrack('booked_marked',{show:String(c.name).slice(0,80)})}catch(e){}
      render();
    });
  }
  // Problems that stop printing, or that the giver should know about.
  function problems(){
    if(form.mode!=='trip')return {stop:'',warn:''};
    const list=rows(),on=included(list);
    if(!on.length)return {stop:list.length?'Tick at least one show to put it on the card.':'Choose shows in the planner first, or make a promise card.',warn:''};
    const unbooked=on.filter(r=>!isBooked(r.c)).map(r=>title(r.c));
    return {stop:'',warn:unbooked.length?`${unbooked.join(', ')} ${unbooked.length>1?'are':'is'} on the card but not marked as booked. Book ${unbooked.length>1?'them':'it'} from the ticket seller before you give the card.`:''};
  }
  function renderPreview(){
    const p=document.getElementById('giftPreview');if(!p)return;
    p.innerHTML=cardHtml();
    const {stop,warn}=problems();
    const w=document.getElementById('giftWarn');
    w.textContent=stop||warn;w.classList.toggle('hidden',!(stop||warn));w.classList.toggle('stop',!!stop);
    document.getElementById('giftPrint').disabled=!!stop;
  }
  function render(){
    const o=ensureOverlay();
    o.querySelectorAll('input[name="giftMode"]').forEach(r=>{r.checked=r.value===form.mode});
    o.querySelector('#giftTrip').classList.toggle('hidden',form.mode!=='trip');
    o.querySelector('#giftIou').classList.toggle('hidden',form.mode!=='iou');
    o.querySelector('#giftIouText').placeholder=`Two ${cityShort()} shows, and we'll pick the dates together`;
    renderShows();renderPreview();
  }
  function open(){
    const o=ensureOverlay();
    const list=rows();
    // Booked shows go on the card; unbooked ones only if the giver ticks them.
    form.include={};for(const r of list)form.include[key(r.d,r.s)]=isBooked(r.c);
    form.mode=list.some(r=>isBooked(r.c))||list.length?'trip':'iou';
    render();
    o.classList.remove('hidden');
    try{window.mtpTrack&&mtpTrack('gift_open',{booked:list.filter(r=>isBooked(r.c)).length,shows:list.length})}catch(e){}
    const first=o.querySelector('input[name="giftMode"]:checked');if(first)first.focus();
  }
  window.mhOpenGift=open;

  // ---- Printing: only the card is printed ----
  function printCard(){
    if(problems().stop)return;
    let pr=document.getElementById('giftPrintArea');
    if(!pr){pr=document.createElement('div');pr.id='giftPrintArea';document.body.appendChild(pr)}
    pr.innerHTML=cardHtml();
    document.body.classList.add('printing-gift');
    const done=()=>{document.body.classList.remove('printing-gift');window.removeEventListener('afterprint',done)};
    window.addEventListener('afterprint',done);
    try{window.mtpTrack&&mtpTrack('gift_print',{mode:form.mode})}catch(e){}
    try{window.print()}catch(e){}
    setTimeout(()=>{if(!window.matchMedia||!window.matchMedia('print').matches)done()},1500);
  }
  window.mhGiftCardHtml=cardHtml; // for tests

  const btn=document.getElementById('giftBtn');
  if(btn)btn.onclick=open;
  document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});

  // ---- Finding it: the Christmas banner and gift mode (2026-11-28, Yuval: "how do people know?") ----
  // Banner on the opening screen from 15 Nov to 24 Dec (or whenever gift mode is on).
  // Gift mode (banner button, or a ?gift=1 link caught in <head>) shows a reminder in the planner and
  // opens this dialog by itself after "Yes, I'm finished".
  const MODE_KEY='mtpGiftMode';
  function giftSeason(now){const d=now||new Date(),m=d.getMonth(),day=d.getDate();return (m===10&&day>=15)||(m===11&&day<=24)}
  function giftMode(){try{return sessionStorage.getItem(MODE_KEY)==='1'}catch(e){return false}}
  function setGiftMode(on){
    try{on?sessionStorage.setItem(MODE_KEY,'1'):sessionStorage.removeItem(MODE_KEY)}catch(e){}
    renderRibbon();
    document.querySelectorAll('.gift-banner').forEach(b=>b.classList.toggle('on',!!on));
  }
  window.mhGiftSeason=giftSeason;
  window.mhGiftMode=giftMode;

  function bannerHtml(){
    const on=giftMode();
    return `<div class="gift-banner${on?' on':''}" role="region" aria-label="Christmas gift"><div class="gb-text"><b>🎁 Giving a theatre trip for Christmas?</b> <span>Plan the shows here, book the tickets from the ticket seller, then print a gift card to wrap.</span><span class="gb-on">You're planning a gift: pick the city below, then choose the shows.</span></div><div class="gb-actions"><button type="button" class="gb-start">Plan a gift trip →</button><a class="gb-how" href="/guides/theatre-trip-gift/">How it works</a></div></div>`;
  }
  function addBanner(){
    const wrap=document.querySelector('#mhBody .mh-wrap');
    if(!wrap||!wrap.querySelector('.mh-paths')||wrap.querySelector('.gift-banner'))return;
    if(!giftSeason()&&!giftMode())return;
    const center=wrap.querySelector('.mh-center');
    const div=document.createElement('div');div.innerHTML=bannerHtml();
    const b=div.firstChild;
    if(center)center.after(b);else wrap.prepend(b);
    b.querySelector('.gb-start').onclick=()=>{
      setGiftMode(true);
      try{window.mtpTrack&&mtpTrack('gift_banner')}catch(e){}
      const go=document.querySelector('#mhBody .mh-card[data-act="know"]');
      if(go)go.click();
    };
  }
  const mhBody=document.getElementById('mhBody');
  if(mhBody){new MutationObserver(addBanner).observe(mhBody,{childList:true,subtree:true});addBanner()}

  // Reminder at the top of the planner while in gift mode. It walks through the steps in order and
  // offers the card only once a show is booked (28 Nov 2026, Yuval: "Make the card now" before any
  // show was chosen made no sense).
  function giftStep(){
    const list=rows();
    if(!list.length)return {n:1,text:'<b>Step 1 of 3:</b> choose the shows for the trip in the planner below.'};
    if(!list.some(r=>isBooked(r.c)))return {n:2,text:`<b>Step 2 of 3:</b> ${list.length} show${list.length===1?'':'s'} chosen. When you're done, press <b>Finish planning</b> to book the tickets from the ticket seller.`};
    return {n:3,text:'<b>Step 3 of 3:</b> make the gift card for the shows you\'ve booked.'};
  }
  function renderRibbon(){
    let r=document.getElementById('giftRibbon');
    if(!giftMode()){if(r)r.remove();return}
    const main=document.querySelector('main');if(!main)return;
    if(!r){
      r=document.createElement('div');r.id='giftRibbon';r.className='gift-ribbon';r.setAttribute('role','status');
      main.prepend(r);
    }
    const st=giftStep();
    if(r.dataset.step===String(st.n)&&r.dataset.text===st.text)return;
    r.dataset.step=String(st.n);r.dataset.text=st.text;
    r.innerHTML=`<span class="gr-text"><b>🎁 Planning a gift.</b> ${st.text}</span>${st.n===3?'<button type="button" class="gr-card">Make the gift card</button>':''}<button type="button" class="gr-off" aria-label="This isn't a gift">✕ Not a gift</button>`;
    const card=r.querySelector('.gr-card');if(card)card.onclick=open;
    r.querySelector('.gr-off').onclick=()=>setGiftMode(false);
  }
  renderRibbon();
  // Keep it up to date as shows are chosen, removed or marked as booked.
  try{
    if(typeof renderDays==='function'){const prevDays=renderDays;renderDays=function(){const out=prevDays.apply(this,arguments);try{renderRibbon()}catch(e){}return out}}
    if(typeof renderDay==='function'){const prevDay=renderDay;renderDay=function(){const out=prevDay.apply(this,arguments);try{renderRibbon()}catch(e){}return out}}
  }catch(e){}
  document.addEventListener('click',()=>setTimeout(()=>{try{renderRibbon()}catch(e){}},0),true);

  // After "Yes, I'm finished", gift mode opens the dialog by itself.
  const fy=document.getElementById('finishYes');
  if(fy){const p=fy.onclick;fy.onclick=function(e){if(p)p.call(this,e);if(giftMode())setTimeout(open,60)}}
})();
