// The gift card's look, shared by the planner (patch-gift-card.mjs inlines it with gift-card.css)
// and the gift guide page (lib/guides-content.js), so both show the same card.
export const GIFT_CARD_CSS = `
/* The card (preview and print): a theatre curtain on top, a playbill-style list below. */
.gift-card{position:relative;background:#fffaf0;border:3px double #c9a24b;border-radius:16px;overflow:hidden;color:#1d1712;font-family:Georgia,serif;box-shadow:0 10px 30px rgba(60,20,10,.18);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.gift-card *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
.gc-top{position:relative;text-align:center;color:#fff4d6;padding:22px 22px 30px;background:repeating-linear-gradient(90deg,rgba(0,0,0,.16) 0 7px,rgba(255,255,255,.05) 7px 14px,rgba(0,0,0,.08) 14px 22px),linear-gradient(180deg,#5e0f12,#8e1b1f 60%,#a32228)}
.gc-top::before{content:"";position:absolute;left:0;right:0;top:0;height:14px;background:radial-gradient(circle at 12px -4px,#3d0a0c 12px,transparent 13px) 0 0/24px 14px repeat-x}
.gc-top::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:12px;background:radial-gradient(circle at 10px 12px,#fffaf0 9px,transparent 10px) 0 0/20px 12px repeat-x}
.gc-bow{display:block;font-size:30px;line-height:1;margin-bottom:6px;filter:drop-shadow(0 2px 2px rgba(0,0,0,.35))}
.gc-to{font-size:18px;font-style:italic;color:#f3d48a;letter-spacing:.02em}
.gc-head{font-size:30px;line-height:1.15;margin-top:4px;color:#fff7e0;text-shadow:0 2px 6px rgba(0,0,0,.35)}
.gc-head::before,.gc-head::after{content:"✦";color:#e3b95a;font-size:16px;vertical-align:middle;margin:0 10px;position:relative;top:-3px}
.gc-dates{font-family:Inter,system-ui,sans-serif;font-size:14px;font-weight:700;letter-spacing:.04em;color:#f3d48a;margin-top:6px}
.gc-body{padding:18px 26px 16px}
.gc-tbc{font-size:20px;font-style:italic;text-align:center;margin:4px 0 6px}
.gc-status{display:inline-block;margin-top:7px;font-family:Inter,system-ui,sans-serif;font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;border-radius:999px;padding:3px 11px}
.gc-status.booked{background:#e3efe8;color:#1f6b4a}
.gc-status.planned{background:#fdefd6;color:#8a5a0a}
.gc-msg{font-style:italic;font-size:18px;text-align:center;margin:0 0 14px;white-space:pre-wrap;color:#5a2a14}
.gc-shows{list-style:none;margin:0;padding:0}
.gc-shows li{padding:12px 0;text-align:center}
.gc-shows li+li{border-top:0}
.gc-shows li+li::before{content:"✦  ✦  ✦";display:block;color:#c9a24b;font-size:11px;letter-spacing:.3em;margin:-4px 0 10px}
.gc-when{font-family:Inter,system-ui,sans-serif;font-size:12.5px;font-weight:700;letter-spacing:.12em;line-height:1.5;color:#8e1b1f;text-transform:uppercase}
.gc-show{font-size:26px;line-height:1.2;margin:3px 0 2px}
.gc-part{font-size:15px;color:#6b665f;font-style:italic}
.gc-detail{font-family:Inter,system-ui,sans-serif;font-size:13.5px;color:#4a4540}
.gc-iou{font-size:25px;text-align:center;margin:6px 0 6px;line-height:1.3}
.gc-iou-when{text-align:center;font-size:19px;font-style:italic;color:#5a2a14;margin:2px 0 12px}
.gc-label{font-family:Inter,system-ui,sans-serif;font-style:normal;font-size:11.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#8e1b1f;margin-right:6px;vertical-align:2px}
.gc-note{font-family:Inter,system-ui,sans-serif;font-size:11.5px;color:#7a736a;text-align:center;border-top:1px solid #eadfc8;margin:14px 0 0;padding-top:10px}
.gc-foot{display:flex;flex-direction:column;align-items:center;gap:6px;padding:4px 26px 16px;text-align:center;font-family:Inter,system-ui,sans-serif}
.gc-from{font-family:Georgia,serif;font-style:italic;font-size:20px;color:#5a2a14;line-height:1.3}
.gc-brand{font-size:10.5px;color:#9a9286;letter-spacing:.05em}
/* Printing and "Save as PDF": solid colours only. iPhone Safari's PDF flattened the see-through curtain
   stripes into black and white bars and smeared the shadowed heading (Yuval, 28 Nov 2026). */
@media print{
  .gift-card,.gift-card *{box-shadow:none!important;text-shadow:none!important;filter:none!important}
  .gift-card .gc-top{background:#8e1b1f!important;background-image:none!important;border-bottom:4px solid #c9a24b}
  .gift-card .gc-top::before,.gift-card .gc-top::after{display:none!important;content:none!important}
  .gift-card .gc-head::before,.gift-card .gc-head::after{color:#e3b95a}
}
`;
