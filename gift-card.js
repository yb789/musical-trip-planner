// "Make it a gift" (2026-11-28, Yuval: Christmas push #5).
// A printable card for giving a theatre trip. The site sells nothing: the giver buys the tickets
// from the seller (Ticketmaster / SeatPlan, through the usual buttons), or leaves them to book
// together later, and prints or saves this card to wrap. The card says what they're seeing; it is
// not a ticket.
// Two kinds of card:
//  - "trip": the trip's dates, and the shows ticked, each one marked "Booked and paid" or
//    "Planned - we'll book it together" (5 Dec 2026, Yuval). With no shows ticked it still carries
//    the dates ("we'll choose the shows together"), so a giver who has only picked dates can make it
//    straight from the planner, without finishing the plan first (5 Dec 2026, Yuval);
//  - "iou": a promise ("two West End shows, we'll pick the dates together"), for a giver who
//    hasn't chosen dates yet.
// The card is saved as a real PDF file drawn with jsPDF (shared from pdf-export.js as mhPdfKit):
// window.print() does nothing on many phones (home-screen app, in-app browsers), so on 5 Dec 2026
// Yuval got no PDF from his phone. Printing stays as a second button.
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

  // ---- The card itself (used for the preview, for printing and for the PDF) ----
  // The giver's words: first letter capitalised so short entries ("happy christmas") look finished.
  function cap(t){return t?t.charAt(0).toUpperCase()+t.slice(1):t}
  const BOOKED_LABEL='✓ Booked and paid';
  const PLANNED_LABEL="Planned · we'll book it together";
  function tripDatesText(){
    const a=state.start,b=state.end;if(!a)return '';
    const da=parseISO(a),db=parseISO(b||a);
    const M=d=>d.toLocaleDateString('en-GB',{month:'long'}),Y=d=>d.getFullYear(),D=d=>d.getDate();
    if(!b||a===b)return fmt(a,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    if(Y(da)!==Y(db))return `${D(da)} ${M(da)} ${Y(da)} – ${D(db)} ${M(db)} ${Y(db)}`;
    if(da.getMonth()!==db.getMonth())return `${D(da)} ${M(da)} – ${D(db)} ${M(db)} ${Y(db)}`;
    return `${D(da)}–${D(db)} ${M(db)} ${Y(db)}`;
  }
  // Everything the card says, worked out once for the preview, the print and the PDF.
  function cardData(){
    const d={mode:form.mode,to:form.to.trim(),from:form.from.trim(),msg:cap(form.message.trim())};
    if(form.mode==='trip'){
      d.head=`You're going to ${cityName()}!`;
      d.dates=tripDatesText();
      d.items=included(rows()).map(({d:day,s,c})=>{
        const part=partOf(c,day),end=endsAbout(c,day),venue=venueOf(c);
        return {date:fmt(day,{weekday:'long',day:'numeric',month:'long',year:'numeric'}),session:SESSION_LABEL[s]||'',time:c.time||'',
          title:title(c),part,venue,end,seat:c.seat||'',detail:[venue,end?`ends about ${end}`:'',c.seat?`Seat ${c.seat}`:''].filter(Boolean).join(' · '),booked:isBooked(c)};
      });
      const booked=d.items.filter(i=>i.booked).length,planned=d.items.length-booked;
      d.tbc=!d.items.length?"The shows: we'll choose them together.":'';
      d.note=!booked?"This card is a promise, not a ticket. We'll choose and book the tickets together from the ticket seller.":
        !planned?"This card is not a ticket. The tickets come from the ticket seller (by email or in the seller's app): bring those to the theatre.":
        "This card is not a ticket. For the booked shows the tickets come from the ticket seller (by email or in the seller's app): bring those to the theatre. The planned shows we'll book together.";
    }else{
      d.head=`A theatre trip to ${cityName()}`;
      d.iou=cap(form.iou.trim())||`Two ${cityShort()} shows, and we'll pick the dates together`;
      d.when=cap(form.when.trim());
      d.note="This card is a promise, not a ticket. We'll choose the shows and dates together and book the tickets from the ticket seller. Plan it with us at musicaltripplanner.com.";
    }
    return d;
  }
  function cardHtml(){
    const d=cardData();
    let h=`<div class="gift-card gift-${d.mode}">`;
    h+=`<div class="gc-top"><span class="gc-bow" aria-hidden="true">🎁</span>${d.to?`<div class="gc-to">For ${esc(d.to)}</div>`:''}`;
    h+=`<div class="gc-head">${esc(d.head)}</div>`;
    if(d.mode==='trip'){
      if(d.dates)h+=`<div class="gc-dates">${esc(d.dates)}</div>`;
      h+='</div><div class="gc-body">';
      if(d.msg)h+=`<p class="gc-msg">${esc(d.msg)}</p>`;
      if(d.items.length){
        h+='<ol class="gc-shows">';
        for(const i of d.items)h+=`<li class="${i.booked?'booked':'planned'}"><div class="gc-when">${esc(i.date)}<br>${esc(i.session)} ${esc(i.time)}</div><div class="gc-show">${esc(i.title)}${i.part?` <span class="gc-part">${esc(i.part)}</span>`:''}</div><div class="gc-detail">${i.venue?esc(i.venue):''}${i.end?`${i.venue?' · ':''}ends about ${esc(i.end)}`:''}${i.seat?` · Seat ${esc(i.seat)}`:''}</div><div class="gc-status ${i.booked?'booked':'planned'}">${esc(i.booked?BOOKED_LABEL:PLANNED_LABEL)}</div></li>`;
        h+='</ol>';
      }else h+=`<p class="gc-tbc">${esc(d.tbc)}</p>`;
    }else{
      h+='</div><div class="gc-body">';
      h+=`<div class="gc-iou">${esc(d.iou)}</div>`;
      if(d.when)h+=`<div class="gc-iou-when"><span class="gc-label">When</span> ${esc(d.when)}</div>`;
      if(d.msg)h+=`<p class="gc-msg">${esc(d.msg)}</p>`;
    }
    h+=`<p class="gc-note">${esc(d.note)}</p></div>`;
    h+=`<div class="gc-foot">${d.from?`<span class="gc-from">With love from ${esc(d.from)}</span>`:'<span></span>'}<span class="gc-brand">Planned with musicaltripplanner.com</span></div></div>`;
    return h;
  }

  // ---- The card as a PDF file (jsPDF, the library the schedule PDF already uses) ----
  const C={red:[142,27,31],dark:[94,15,18],gold:[201,162,75],cream:[255,250,240],ink:[29,23,18],brown:[90,42,20],grey:[122,115,106],
    pale:[243,212,138],okBg:[227,239,232],ok:[31,107,74],planBg:[253,239,214],plan:[138,90,10]};
  function pdfText(v){
    const k=window.mhPdfKit;
    return String(v??'').split('\n').map(line=>(k?k.clean(line):line).replace(/✓\s*/g,'').replace(/\s+/g,' ').trim()).join('\n').trim();
  }
  function buildGiftPdf(){
    const {jsPDF}=window.jspdf;
    const doc=new jsPDF({orientation:'portrait',unit:'pt',format:'a4'});
    const PW=doc.internal.pageSize.getWidth(),PH=doc.internal.pageSize.getHeight();
    const X=58,W=PW-2*X,CX=PW/2,TW=W-60,TOP=46,BOTTOM=PH-46;
    const d=cardData();
    const block=(str,size,font,style,color,lh=1.28,width=TW)=>{
      doc.setFont(font,style);doc.setFontSize(size);
      const lines=[];for(const para of pdfText(str).split('\n'))lines.push(...doc.splitTextToSize(para||' ',width));
      return {lines,size,font,style,color,lh,h:lines.length*size*lh};
    };
    // Two passes: the first only measures (page breaks, frame heights), the second draws.
    function run(draw,frames){
      let page=0,y=TOP;const heights=[];
      const put=(b,gap=0)=>{
        if(draw){doc.setFont(b.font,b.style);doc.setFontSize(b.size);doc.setTextColor(...b.color);
          b.lines.forEach((ln,i)=>doc.text(ln,CX,y+b.size*0.92+i*b.size*b.lh,{align:'center'}))}
        y+=b.h+gap;
      };
      const frame=()=>{if(draw){doc.setFillColor(...C.cream);doc.roundedRect(X,TOP,W,frames[page],14,14,'F')}};
      const border=()=>{if(draw){const h=frames[page];doc.setDrawColor(...C.gold);doc.setLineWidth(2.2);doc.roundedRect(X,TOP,W,h,14,14,'S');doc.setLineWidth(0.7);doc.roundedRect(X+5,TOP+5,W-10,h-10,10,10,'S')}};
      const fits=h=>y+h<=BOTTOM-18;
      const breakPage=()=>{heights.push(y-TOP+16);border();page++;if(draw)doc.addPage();y=TOP+26;frame()};
      frame();
      // The curtain: a red band with the names and the heading.
      const to=d.to?block(`For ${d.to}`,15,'times','italic',C.pale):null;
      const head=block(d.head,27,'times','normal',C.cream,1.15);
      const dates=d.dates?block(d.dates,13,'helvetica','bold',C.pale):null;
      const bandH=26+(to?to.h+4:0)+head.h+(dates?dates.h+6:0)+24;
      if(draw){
        doc.setFillColor(...C.red);doc.roundedRect(X,TOP,W,bandH,14,14,'F');doc.rect(X,TOP+bandH-18,W,18,'F');
        doc.setFillColor(...C.dark);doc.rect(X,TOP+bandH-5,W,5,'F');
        doc.setFillColor(...C.gold);doc.rect(X,TOP+bandH,W,2.5,'F');
      }
      y=TOP+26;
      if(to)put(to,4);
      put(head,dates?6:0);
      if(dates)put(dates);
      y=TOP+bandH+22;
      if(d.msg)put(block(d.msg,15,'times','italic',C.brown),14);
      if(d.mode==='trip'){
        if(!d.items.length)put(block(d.tbc,17,'times','italic',C.ink),6);
        d.items.forEach((i,n)=>{
          const when=block(`${i.date}  -  ${i.session} ${i.time}`.toUpperCase(),9.5,'helvetica','bold',C.red);
          const show=block(i.part?`${i.title} (${i.part})`:i.title,20,'times','normal',C.ink,1.18);
          const det=i.detail?block(i.detail,10,'helvetica','normal',C.grey):null;
          const pillH=18,sep=n?18:0,need=sep+when.h+4+show.h+3+(det?det.h+5:0)+pillH+12;
          if(!fits(need))breakPage();
          else if(n){
            if(draw){doc.setFillColor(...C.gold);for(const k of [-16,0,16]){const cx=CX+k,cy=y+6;doc.triangle(cx,cy-3.5,cx+3.5,cy,cx,cy+3.5,'F');doc.triangle(cx,cy-3.5,cx-3.5,cy,cx,cy+3.5,'F')}}
            y+=sep;
          }
          put(when,4);put(show,3);if(det)put(det,5);
          const label=pdfText(i.booked?BOOKED_LABEL:PLANNED_LABEL).toUpperCase();
          doc.setFont('helvetica','bold');doc.setFontSize(9);
          const pw=doc.getTextWidth(label)+(i.booked?36:22);
          if(draw){
            doc.setFillColor(...(i.booked?C.okBg:C.planBg));doc.roundedRect(CX-pw/2,y,pw,pillH,9,9,'F');
            doc.setTextColor(...(i.booked?C.ok:C.plan));
            if(i.booked){ // a tick drawn as two strokes (the built-in fonts have no tick character)
              doc.setDrawColor(...C.ok);doc.setLineWidth(1.6);const tx=CX-pw/2+11,ty=y+pillH/2;
              doc.line(tx,ty,tx+3,ty+3.2);doc.line(tx+3,ty+3.2,tx+8.5,ty-3.5);
              doc.text(label,CX+7,y+12.4,{align:"center"});
            }else doc.text(label,CX,y+12.4,{align:'center'});
          }
          y+=pillH+12;
        });
      }else{
        put(block(d.iou,21,'times','normal',C.ink,1.25),6);
        if(d.when)put(block(`When: ${d.when}`,15,'times','italic',C.brown),8);
      }
      // The small print and the signature.
      const note=block(d.note,9,'helvetica','normal',C.grey,1.35);
      const from=d.from?block(`With love from ${d.from}`,17,'times','italic',C.brown):null;
      const brand=block('Planned with musicaltripplanner.com',8.5,'helvetica','normal',[154,146,134]);
      const tail=14+note.h+14+(from?from.h+6:0)+brand.h+4;
      if(!fits(tail))breakPage();
      y+=6;
      if(draw){doc.setDrawColor(234,223,200);doc.setLineWidth(0.8);doc.line(X+40,y,X+W-40,y)}
      y+=10;put(note,14);if(from)put(from,6);put(brand,4);
      heights.push(y-TOP+18);border();
      return heights;
    }
    const frames=run(false);
    run(true,frames);
    doc.setProperties({title:`${d.head} - gift card`,creator:'musicaltripplanner.com'});
    return doc;
  }
  window.mhBuildGiftPdf=buildGiftPdf; // for tests

  // ---- The dialog ----
  function ensureOverlay(){
    let o=document.getElementById('giftOverlay');if(o)return o;
    o=document.createElement('div');o.id='giftOverlay';o.className='overlay hidden';
    o.innerHTML=`<div class="modal gift-modal" role="dialog" aria-modal="true" aria-labelledby="giftTitle">
<h2 id="giftTitle">Give this trip as a gift</h2>
<div class="gift-how"><b>How it works</b><ol>
<li><b>Choose the shows, or just the dates.</b> Each show on the card says whether it is <b>booked and paid</b> or only <b>planned</b>, to book together later.</li>
<li><b>Buy the tickets from the ticket seller</b> (Ticketmaster or SeatPlan) and mark each show as booked. Musical Trip Planner doesn't sell tickets: you pay the seller, and the seller sends the tickets to you.</li>
<li><b>Save the card as a PDF, print it and wrap it.</b> It shows what they're going to see. It is not a ticket, so keep the seller's tickets safe for the day.</li></ol></div>
<fieldset class="gift-modes"><legend>Which card?</legend>
<label><input type="radio" name="giftMode" value="trip"> <span><b>This trip</b><br><small>The dates, and the shows you tick, each marked booked or planned</small></span></label>
<label><input type="radio" name="giftMode" value="iou"> <span><b>No dates yet</b><br><small>A promise card: "a trip to see two shows, we'll pick the dates together"</small></span></label>
</fieldset>
<div id="giftTrip" class="gift-section"><h3>Shows on the card</h3><div id="giftShows"></div></div>
<div id="giftIou" class="gift-section hidden"><h3>The promise</h3>
<div class="field"><label for="giftIouText">What you're giving</label><input id="giftIouText" maxlength="90" placeholder=""></div>
<div class="field"><label for="giftWhen">When (optional)</label><input id="giftWhen" maxlength="60" placeholder="e.g. Spring 2027, or your birthday weekend"></div></div>
<div class="gift-section"><h3>Your words</h3>
<div class="gift-names"><div class="field"><label for="giftTo">For (optional)</label><input id="giftTo" maxlength="40" placeholder="e.g. Mum"></div>
<div class="field"><label for="giftFrom">From (optional)</label><input id="giftFrom" maxlength="40" placeholder="e.g. Dan"></div></div>
<div class="field"><label for="giftMsg">Message (optional)</label><textarea id="giftMsg" rows="3" maxlength="${MAX_MSG}" placeholder="Two shows, one weekend, just us."></textarea></div></div>
<h3>Your card</h3><div id="giftPreview" class="gift-preview" aria-live="polite"></div>
<p id="giftWarn" class="gift-warn hidden"></p>
<p class="small" id="giftSaveHint"></p>
<div class="actions"><button type="button" id="giftClose">Close</button><button type="button" id="giftPrint">Print</button><button type="button" id="giftPdf" class="primary">Save the card as PDF</button></div>
</div>`;
    document.body.appendChild(o);
    o.addEventListener('click',e=>{if(e.target===o)close()});
    o.querySelector('#giftClose').onclick=close;
    o.querySelector('#giftPrint').onclick=printCard;
    o.querySelector('#giftPdf').onclick=savePdf;
    const touch=!!(window.mhPdfKit&&window.mhPdfKit.isTouch());
    o.querySelector('#giftPdf').textContent=touch?'Save / share the card (PDF)':'Save the card as PDF';
    o.querySelector('#giftSaveHint').innerHTML=touch?'The card is saved as a PDF file: save it to your files, print it or send it from the share menu.':'The card is saved as a PDF file to print or send. <b>Print</b> prints it straight away.';
    o.querySelectorAll('input[name="giftMode"]').forEach(r=>r.addEventListener('change',()=>{form.mode=r.value;render()}));
    const bind=(id,k)=>{const el=o.querySelector('#'+id);el.addEventListener('input',()=>{form[k]=el.value;renderPreview()})};
    bind('giftTo','to');bind('giftFrom','from');bind('giftMsg','message');bind('giftIouText','iou');bind('giftWhen','when');
    return o;
  }
  function close(){const o=document.getElementById('giftOverlay');if(o)o.classList.add('hidden')}

  function renderShows(){
    const box=document.getElementById('giftShows');if(!box)return;
    const list=rows();
    if(!list.length){box.innerHTML='<p class="small gift-noshows">No shows are chosen for this trip yet. The card will show your dates and say you\'ll choose the shows together. Or choose them in the planner first.</p>';return}
    const booked=list.filter(r=>isBooked(r.c)).length;
    let h=booked?'':'<p class="gift-none"><b>None of these shows is marked as booked yet.</b> On the card they will say <i>Planned · we\'ll book it together</i>. Bought the tickets already? Press <b>I\'ve booked it</b>. Or book them now from the ticket seller.</p>';
    h+='<ul class="gift-shows">';
    for(const {d,s,c} of list){
      const k=key(d,s),on=!!form.include[k],b=isBooked(c);
      h+=`<li class="${b?'booked':'not-booked'}"><label><input type="checkbox" data-k="${esc(k)}"${on?' checked':''}> <span><span class="gift-show-when">${esc(fmt(d,{weekday:'short',day:'numeric',month:'short'}))} · ${esc(c.time||'')}</span> <b>${esc(title(c))}</b></span></label>`;
      h+=b?'<span class="gift-status ok">✓ Booked</span>':`<span class="gift-status no">Planned, not booked</span><button type="button" class="gift-book" data-d="${esc(d)}" data-s="${esc(s)}">Book it now ↗</button><button type="button" class="gift-mark" data-d="${esc(d)}" data-s="${esc(s)}">I've booked it</button>`;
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
    if(!state.start)return {stop:'Choose the trip dates in the planner first, or make a promise card.',warn:''};
    const list=rows(),on=included(list);
    if(!on.length)return {stop:'',warn:list.length?"No show is ticked, so the card shows the dates and says you'll choose the shows together.":''};
    const unbooked=on.filter(r=>!isBooked(r.c)).map(r=>title(r.c));
    return {stop:'',warn:unbooked.length?`${unbooked.join(', ')} ${unbooked.length>1?'are':'is'} on the card as planned, not booked: the card says you'll book ${unbooked.length>1?'them':'it'} together. Already bought the tickets? Press "I've booked it".`:''};
  }
  function renderPreview(){
    const p=document.getElementById('giftPreview');if(!p)return;
    p.innerHTML=cardHtml();
    const {stop,warn}=problems();
    const w=document.getElementById('giftWarn');
    w.textContent=stop||warn;w.classList.toggle('hidden',!(stop||warn));w.classList.toggle('stop',!!stop);
    document.getElementById('giftPrint').disabled=!!stop;
    document.getElementById('giftPdf').disabled=!!stop;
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
    // Every chosen show goes on the card, marked booked or planned; the giver can untick any.
    // With dates chosen it is always the trip card, shows or not (5 Dec 2026: with dates but no
    // shows it used to open on "Dates not chosen yet").
    form.include={};for(const r of list)form.include[key(r.d,r.s)]=true;
    form.mode=state.start?'trip':'iou';
    try{window.mhPdfKit&&window.mhPdfKit.load().catch(()=>{})}catch(e){} // ready before the tap
    render();
    o.classList.remove('hidden');
    try{window.mtpTrack&&mtpTrack('gift_open',{booked:list.filter(r=>isBooked(r.c)).length,shows:list.length})}catch(e){}
    const first=o.querySelector('input[name="giftMode"]:checked');if(first)first.focus();
  }
  window.mhOpenGift=open;

  // ---- Saving the card as a PDF file ----
  function giftFileName(){
    const who=form.to.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    return `theatre-gift-card-${state.city==='london'?'west-end':'broadway'}${who?'-for-'+who:''}.pdf`;
  }
  async function savePdf(){
    if(problems().stop)return;
    const kit=window.mhPdfKit,btn=document.getElementById('giftPdf');
    const label=btn.textContent;
    try{
      if(!kit)throw new Error('PDF tools not on the page');
      if(!kit.ready()){btn.textContent='Preparing the PDF…';btn.disabled=true;await kit.load()}
      const blob=buildGiftPdf().output('blob');
      try{window.mtpTrack&&mtpTrack('gift_pdf',{mode:form.mode})}catch(e){}
      await kit.deliver(blob,giftFileName(),'Theatre trip gift card');
    }catch(e){
      console.error('Gift card PDF failed, opening the print window instead',e);
      printCard();
    }finally{btn.textContent=label;btn.disabled=!!problems().stop}
  }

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
    // Outside the Christmas weeks the banner only shows in gift mode (from the gift guide), and the
    // gift can be for a birthday or anything else.
    const xmas=giftSeason();
    return `<div class="gift-banner${on?' on':''}" role="region" aria-label="${xmas?'Christmas gift':'Theatre trip gift'}"><div class="gb-text"><b>🎁 ${xmas?'Giving a theatre trip for Christmas?':'Giving a theatre trip as a gift?'}</b> <span>Plan the shows here, book the tickets from the ticket seller, then print a gift card to wrap.</span><span class="gb-on">You're planning a gift: pick the city and the trip dates, then choose the shows.</span></div><div class="gb-actions"><button type="button" class="gb-start">Plan a gift trip →</button><a class="gb-how" href="/guides/theatre-trip-gift/">How it works</a></div></div>`;
  }
  function addBanner(){
    const wrap=document.querySelector('#mhBody .mh-wrap');
    if(!wrap||!wrap.querySelector('.mh-paths')||wrap.querySelector('.gift-banner'))return;
    if(!giftSeason()&&!giftMode())return;
    // 15 Dec 2026 (start screen "D"): one slim line under the two ways in, not a big box above them.
    const help=wrap.querySelector('.mh-help'),center=wrap.querySelector('.mh-center');
    const div=document.createElement('div');div.innerHTML=bannerHtml();
    const b=div.firstChild;
    if(help)help.after(b);else if(center)center.after(b);else wrap.prepend(b);
    b.querySelector('.gb-start').onclick=()=>{
      setGiftMode(true);
      try{window.mtpTrack&&mtpTrack('gift_banner')}catch(e){}
      // The trip's dates come first: the "By my dates" tab and its calendar.
      const tab=document.querySelector('#mhBody #mhTabDates');
      if(tab&&tab.getAttribute('aria-selected')!=='true')tab.click();
      const cal=document.querySelector('#mhBody #mhCal');
      if(cal){cal.scrollIntoView({block:'center'});const day=cal.querySelector('.mh-day:not([disabled])');if(day)day.focus({preventScroll:true})}
      else{const go=document.querySelector('#mhBody [data-act="know"]');if(go)go.click()}
    };
  }
  const mhBody=document.getElementById('mhBody');
  if(mhBody){new MutationObserver(addBanner).observe(mhBody,{childList:true,subtree:true});addBanner()}

  // Reminder at the top of the planner while in gift mode. It walks through the steps in order.
  // The card can be made at any step once the dates are chosen (5 Dec 2026, Yuval: with only the
  // dates chosen there was no way to wrap it without going through the whole plan). The card says
  // which shows are booked and which are only planned.
  function giftStep(){
    const list=rows();
    if(!list.length)return {n:1,text:"<b>Step 1 of 3:</b> choose the shows for the trip in the planner below, or make the card now for these dates and choose the shows together later."};
    if(!list.some(r=>isBooked(r.c)))return {n:2,text:`<b>Step 2 of 3:</b> ${list.length} show${list.length===1?'':'s'} chosen. Press <b>Finish planning</b> to book the tickets from the ticket seller, or make the card now: shows not booked yet say you'll book them together.`};
    return {n:3,text:'<b>Step 3 of 3:</b> make the gift card for your trip.'};
  }
  function renderRibbon(){
    let r=document.getElementById('giftRibbon');
    if(!giftMode()){if(r)r.remove();return}
    const main=document.querySelector('main');if(!main)return;
    if(!r){
      r=document.createElement('div');r.id='giftRibbon';r.className='gift-ribbon';r.setAttribute('role','status');
      main.prepend(r);
    }
    const st=giftStep(),sig=st.n+'|'+(state.start?1:0)+'|'+st.text;
    if(r.dataset.sig===sig)return;
    r.dataset.sig=sig;
    r.innerHTML=`<span class="gr-text"><b>🎁 Planning a gift.</b> ${st.text}</span>${state.start?'<button type="button" class="gr-card">Make the gift card</button>':''}<button type="button" class="gr-off" aria-label="This isn't a gift">✕ Not a gift</button>`;
    const card=r.querySelector('.gr-card');if(card)card.onclick=open;
    r.querySelector('.gr-off').onclick=()=>setGiftMode(false);
  }
  renderRibbon();

  // A gift button in the planner's own toolbar, so a card can be made as soon as the dates are
  // chosen, without finishing the plan first (5 Dec 2026, Yuval).
  function addToolbarButton(){
    const tools=document.querySelector('.trip-bar .tools');
    if(!tools||document.getElementById('giftTripBtn'))return;
    const b=document.createElement('button');b.type='button';b.id='giftTripBtn';b.textContent='🎁 Make it a gift';
    b.onclick=()=>{try{window.mtpTrack&&mtpTrack('gift_toolbar')}catch(e){}open()};
    const fin=document.getElementById('finishBtn');
    if(fin&&fin.parentNode===tools)tools.insertBefore(b,fin);else tools.appendChild(b);
  }
  addToolbarButton();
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
