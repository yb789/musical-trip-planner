// Own usage counter: sends small anonymous beacons to /api/event (no cookies, no IP stored).
// Counts: the steps of "Help me choose", page views (with the referring site's host name, or the utm_source name of our own links), dates chosen, finished, exports, share,
// ticket (affiliate) clicks, shared plan opened. The server adds the visitor's country from Vercel's
// geolocation header; the IP address itself is never stored.
// Opt out on this browser: open any page with ?notrack=1 (undo with ?notrack=0). Used to keep the
// owner's own visits out of the numbers; ticket links then carry nt=1 so /go doesn't count them either.
(function(){
  // A person's tap or click on a ticket link stamps the link with the time (ck=…), so /go can tell it
  // from a crawler that merely follows the link and send the person straight to the seller. Chrome
  // marks a person's click itself (Sec-Fetch-User); Safari doesn't, so without the stamp every Safari
  // and iPhone visitor got the "Continue to <seller>" page first. Only real input counts (isTrusted).
  var ck=function(e){if(!e.isTrusted)return;var a=e.target&&e.target.closest?e.target.closest('a[href]'):null;if(!a)return;try{var u=new URL(a.href,location.href);if(u.hostname===location.hostname&&u.pathname==='/go'){u.searchParams.set('ck',Date.now().toString(36));a.href=u.toString()}}catch(x){}};
  ['pointerdown','mousedown','touchstart','click','auxclick'].forEach(function(t){document.addEventListener(t,ck,true)});
  document.addEventListener('keydown',function(e){if(e.key==='Enter')ck(e)},true);
  var off=false;try{var q=location.search.match(/[?&]notrack=([01])\b/);if(q){if(q[1]==='1')localStorage.setItem('mtpNoTrack','1');else localStorage.removeItem('mtpNoTrack')}off=localStorage.getItem('mtpNoTrack')==='1'}catch(e){}
  if(off){window.mtpTrack=function(){};
    // Ticket clicks are counted on the server by /go, so tell it not to count this browser's clicks.
    var nt=function(e){var a=e.target&&e.target.closest?e.target.closest('a[href]'):null;if(!a)return;try{var u=new URL(a.href,location.href);if(u.hostname===location.hostname&&u.pathname==='/go'&&u.searchParams.get('nt')!=='1'){u.searchParams.set('nt','1');a.href=u.toString()}}catch(x){}};
    document.addEventListener('mousedown',nt,true);document.addEventListener('click',nt,true);document.addEventListener('keydown',function(e){if(e.key==='Enter')nt(e)},true);
    return}
  var city=function(){try{var c=(window.state&&state.city)||document.body.dataset.city||'';if(!c){var m=location.pathname.match(/^\/(london|new-york)\b/);c=m?(m[1]==='new-york'?'broadway':'london'):''}return c==='new-york'?'broadway':c}catch(e){return ''}};
  function send(event,extra){try{var b=JSON.stringify(Object.assign({event:event,page:location.pathname,city:city()},extra||{}));if(navigator.sendBeacon){navigator.sendBeacon('/api/event',new Blob([b],{type:'application/json'}))}else{fetch('/api/event',{method:'POST',headers:{'Content-Type':'application/json'},body:b,keepalive:true}).catch(function(){})}}catch(e){}}
  window.mtpTrack=send;
  var buttons={finishYes:'finished',excelBtn:'export_excel',pdfBtn:'export_pdf',icsBtn:'export_ics',shareBtn:'share_open',shareBtn2:'share_open',fabPlanner:'planner_fab',pinSave:'pin_save'};
  document.addEventListener('click',function(e){
    var t=e.target&&e.target.closest?e.target.closest('button,a'):null;if(!t)return;
    if(t.id&&buttons[t.id])send(buttons[t.id]);
    if(t.tagName==='A'&&t.href){var h='';try{var lu=new URL(t.href);h=lu.hostname;if(lu.pathname==='/go'&&lu.searchParams.get('u'))h=new URL(lu.searchParams.get('u')).hostname}catch(x){}
      var seller=/sjv\.io$|seatplan\.com$/.test(h)?'seatplan':/evyy\.net$|ticketmaster\./.test(h)?'ticketmaster':/i108736\.net$|londontheatredirect\.com$/.test(h)?'ltd':'';
      if(seller){var card=t.closest('.show-card,article,.cta,[data-show]');var el=card&&(card.querySelector('[data-show]')||card.querySelector('.show-title,h1,h2,h3'));var show=(el&&(el.dataset.show||el.textContent))||(document.querySelector('main h1,h1')||{}).textContent||'';send('ticket_click',{seller:seller,show:String(show).trim().slice(0,80)})}}
  },true);
  var ref='';try{if(document.referrer){var rh=new URL(document.referrer).hostname;if(rh!==location.hostname)ref=rh}}catch(e){}
  // Links we post ourselves carry ?utm_source=<name> (instagram, facebook…), because apps such as Instagram
  // open the site without a referrer and the visit would count as "Direct". Only the name is sent.
  var utm='';try{var um=location.search.match(/[?&]utm_source=([^&#]*)/);if(um)utm=decodeURIComponent(um[1]).toLowerCase().slice(0,30)}catch(e){}
  send('pageview',{ref:ref,utm:utm});
  // Coming back on another day (2 Jan 2027). The browser itself remembers the day of its last visit, no name or
  // number, and we are only told how long ago that was: one of three steps, once a day.
  try{var today=new Date().toISOString().slice(0,10),last=localStorage.getItem('mtpLastVisit')||'';
    if(last!==today){localStorage.setItem('mtpLastVisit',today);var gone=Math.round((Date.parse(today)-Date.parse(last))/864e5);
      if(gone>0)send('return_visit',{show:gone<=7?'1-7 days':gone<=30?'8-30 days':'over 30 days'})}}catch(e){}
  if(/[?&]plan=/.test(location.search)||window.MH_SHARED_PLAN)send('plan_opened');
})();
