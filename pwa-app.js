'use strict';
const manifest = {
  name: 'نور السحاب للتوصيل', short_name: 'نور السحاب',
  description: 'اطلب غسيلك من جوالك — مغاسل نور السحاب',
  lang: 'ar', dir: 'rtl', start_url: '/app', scope: '/app',
  display: 'standalone', orientation: 'portrait',
  background_color: '#e8f6fc', theme_color: '#0B6FB8',
  icons: [
    { src: '/app/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/app/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }
  ]
};
const sw = `
const C='noor-pwa-v3-live';
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['/app','/app/manifest.webmanifest','/app/icon-192.png'])).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(clients.claim())});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.pathname.startsWith('/api/'))return;
  e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request)));
});`;

function pwaHtml() {
return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<title>نور السحاب للتوصيل</title>
<link rel="manifest" href="/app/manifest.webmanifest">
<meta name="theme-color" content="#0B6FB8">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="نور السحاب">
<link rel="apple-touch-icon" href="/app/icon-192.png">
<style>
*{box-sizing:border-box;font-family:system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif;-webkit-tap-highlight-color:transparent}
html,body{overflow-x:hidden;max-width:100vw}
body{margin:0;color:#0b2e44;background:linear-gradient(180deg,#dff2fa,#eef9fd);min-height:100vh;padding-bottom:118px}
header{position:relative;color:#fff;text-align:center;overflow:hidden}
header .hero{display:block;width:100%;height:205px;object-fit:cover;object-position:50% 30%}
header .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(3,70,110,0) 35%,rgba(2,52,88,.94))}
header .ttl{position:absolute;left:0;right:0;bottom:8px;padding:0 14px;text-shadow:0 2px 10px rgba(0,30,50,.7)}
header h1{margin:0;font-size:27px;font-weight:900}header p{margin:2px 0 0;font-size:13.5px}
main{padding:10px 9px;max-width:720px;margin:auto}
.card{background:rgba(255,255,255,.96);border-radius:20px;padding:15px;margin-bottom:11px;box-shadow:0 6px 18px rgba(0,70,110,.15)}
button{border:0;border-radius:14px;padding:13px 15px;font-size:16px;font-weight:800;cursor:pointer;background:#e0f0f8;color:#0369a1;min-height:50px}
button.primary{background:linear-gradient(135deg,#0369a1,#0891b2);color:#fff}
button.green{background:linear-gradient(135deg,#16a34a,#22c55e);color:#fff}
button.wa{background:#25D366;color:#fff}button:active{opacity:.75}
input,select,textarea{width:100%;padding:14px;border:1.5px solid #b8d6e6;border-radius:14px;font-size:16px;background:#fff;margin:4px 0 12px}
label{font-weight:800;font-size:15px;color:#073b5c}
.chips{display:flex;gap:6px;overflow-x:auto;margin:0 0 9px;padding-bottom:2px}
.chips button{padding:6px 13px;border-radius:18px;min-height:34px;font-size:13px;white-space:nowrap;background:#fff}
.chips button.on{background:linear-gradient(135deg,#0369a1,#0891b2);color:#fff}
#grid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}
@media(min-width:560px){#grid{grid-template-columns:repeat(3,1fr)}}
.tile{position:relative;padding:24px 8px 10px;border-radius:22px;background:#fff;margin-top:14px;border:2.5px solid #d7e9f2;box-shadow:0 3px 10px rgba(0,70,110,.1);text-align:center;display:flex;flex-direction:column;align-items:center}
.tile.sel{border-color:#0284c7;background:#e8f6fc}
.tile img{display:block;width:100%;aspect-ratio:1/1;object-fit:contain;border-radius:16px;background:#f3e9d2;margin-bottom:7px}
.tile .hanger{position:absolute;top:-17px;left:50%;transform:translateX(-50%);font-size:30px;z-index:3}
.tile .nm{font-weight:900;font-size:19px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.tile .pr{color:#0369a1;font-weight:900;font-size:14px}
.qbadge{position:absolute;top:6px;inset-inline-start:6px;background:#c0392b;color:#fff;border-radius:50%;width:30px;height:30px;line-height:30px;font-size:16px;font-weight:900;z-index:2}
.ctl{display:flex;gap:5px;width:100%;margin-top:5px}
.ctl button{flex:1;min-height:38px;padding:2px 0;border-radius:10px;font-size:19px;background:#e3f0f8}
.svcWrap{position:relative;width:100%;margin-top:6px}
.svcBtn{width:100%;min-height:38px;padding:5px 4px;font-size:12.5px;background:#fdf0d0;color:#92600a;white-space:nowrap;overflow:hidden}
.svcMenu{position:absolute;top:calc(100% + 4px);right:0;width:290px;max-width:92vw;background:#fff;border:1.5px solid #b8d6e6;border-radius:12px;box-shadow:0 10px 28px rgba(3,60,100,.35);z-index:60;padding:5px;text-align:right}
.svcMenu .row{display:flex;align-items:center;gap:5px;padding:2px 0;border-bottom:1px solid #e2eef5}
.svcMenu .row:last-child{border-bottom:0}
.svcMenu .svc{flex:1;white-space:nowrap;min-height:38px;padding:5px 6px;font-size:12.5px;background:#fff;color:#0b2e44;text-align:right;overflow:hidden}
.svcMenu .svc.on{background:#1eb85a;color:#fff}
.svcMenu .all{min-height:34px;padding:4px 7px;font-size:11.5px;border:1.5px solid #1e9e57;background:#eafff2;color:#146c3c;white-space:nowrap}
#sticky{position:fixed;bottom:70px;left:10px;right:10px;z-index:6;display:none;align-items:center;gap:12px;background:#063a5c;color:#fff;border-radius:16px;padding:11px 14px;box-shadow:0 10px 26px rgba(0,50,80,.4);font-weight:900}
#sticky .inf{flex:1;font-size:15px;line-height:1.5}#sticky button{background:#1db954;color:#fff;min-width:38%}
nav{position:fixed;bottom:0;left:0;right:0;background:rgba(255,255,255,.97);display:flex;box-shadow:0 -4px 18px rgba(0,70,110,.2);z-index:5;padding-bottom:env(safe-area-inset-bottom)}
nav button{flex:1;background:none;border-radius:0;padding:11px 2px 13px;font-size:12.5px;color:#5a7c90;position:relative}
nav button.on{color:#0369a1;font-weight:900}
nav button.gold{background:linear-gradient(180deg,#f6c453,#d99a16);color:#fff;border-radius:50%;width:58px;height:58px;flex:0 0 58px;margin-top:-24px;border:3px solid #fff;box-shadow:0 6px 16px rgba(217,154,22,.55)}
.bdg{position:absolute;top:2px;inset-inline-start:calc(50% - 28px);background:#c0392b;color:#fff;border-radius:12px;padding:1px 8px;font-size:12px;font-weight:900}
.line{display:flex;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid #e2eef5}
.line img{width:64px;height:64px;object-fit:contain;border-radius:13px;background:#f3e9d2}
.line .inf{flex:1}.line .nm{font-weight:900}.meta{color:#4d7186;font-size:13.5px;line-height:1.8}
.mini{display:flex;gap:6px;align-items:center}.mini button{width:38px;height:38px;min-height:38px;border-radius:50%;padding:0;font-size:18px}
.tot{display:flex;justify-content:space-between;padding:7px 0;font-size:16px}
.tot.big{font-size:20px;font-weight:900;color:#073b5c;border-top:2px solid #cfe7f2;margin-top:6px;padding-top:12px}
.tgl{display:flex;gap:8px;margin:6px 0 12px}.tgl button{flex:1;background:#fff;border:2px solid #cfe7f2;color:#5a7c90}
.tgl button.on{border-color:#0891b2;background:#e6f4fb;color:#0369a1}
.empty{text-align:center;color:#4d7186;padding:34px 12px;background:#fff;border-radius:20px;line-height:1.9}
.note{background:#fff8e6;border:1.5px solid #f5d98b;border-radius:14px;padding:11px 13px;font-size:14.5px;line-height:1.9;color:#7a5b00;margin:10px 0}
.err{background:#fdecec;border:2px solid #f0a3a3;color:#8b1a1a;border-radius:14px;padding:12px;line-height:1.8;margin:10px 0;font-weight:700}
.ok{background:#eafff2;border:2px solid #7bd8a4;color:#146c3c;border-radius:14px;padding:12px;line-height:1.8;margin:10px 0;font-weight:800}
.loyal{background:linear-gradient(135deg,#0369a1,#0891b2 55%,#f59e0b);color:#fff;border-radius:22px;padding:20px;text-align:center;margin-bottom:11px}
.loyal .pts{font-size:46px;font-weight:900;line-height:1.1}
.tlStep{display:flex;gap:11px;padding-bottom:14px}.tlDot{flex:0 0 31px;width:31px;height:31px;border-radius:50%;background:#e2e8f0;color:#94a3b8;display:flex;align-items:center;justify-content:center;border:2px solid #fff}
.tlStep.done .tlDot{background:#22c55e;color:#fff}.tlStep.now .tlDot{background:#0369a1;color:#fff}
.tlStep .st{font-weight:900;color:#94a3b8}.tlStep.done .st{color:#15803d}.tlStep.now .st{color:#0369a1}
.prog{height:12px;background:#dbeafe;border-radius:8px;overflow:hidden;margin:10px 0}.prog i{display:block;height:100%;background:linear-gradient(90deg,#0891b2,#22c55e)}
h2{font-size:20px;margin:14px 2px 10px;color:#073b5c}
.full{width:100%}.rowB{display:flex;justify-content:space-between;align-items:center;gap:8px}
.liveHero{background:linear-gradient(180deg,#fff5f5,#fff);border:3px solid #ef4444;border-radius:20px;padding:13px;margin:4px 0 14px;box-shadow:0 10px 28px rgba(239,68,68,.28)}
.liveBadge{background:#dc2626;color:#fff;font-weight:900;font-size:19px;padding:6px 16px;border-radius:999px;animation:livePulse 1.2s infinite}
@keyframes livePulse{0%,100%{transform:scale(1)}50%{transform:scale(1.07);opacity:.82}}
.liveTitle{font-size:19px;font-weight:900;color:#991b1b}.liveSub{color:#7f1d1d;font-size:13.5px;font-weight:700;line-height:1.7}
.liveMap{width:100%;height:340px;border:3px solid #fca5a5;border-radius:16px;margin:11px 0 9px;background:#e0f2fe}
.liveWait{padding:26px 14px;text-align:center;color:#991b1b;font-weight:900;line-height:2;background:#fff;border:2px dashed #fca5a5;border-radius:16px;margin:11px 0 9px}
.liveStats{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin:8px 0}.liveStat{background:#fff;border:1.5px solid #fecaca;border-radius:13px;padding:8px 6px;text-align:center}.liveStat .k{font-size:12px;color:#991b1b;font-weight:800}.liveStat .v{font-size:17px;font-weight:900;color:#073b5c}
.liveBtn{width:100%;background:linear-gradient(135deg,#dc2626,#ef4444);color:#fff;font-size:18px;font-weight:900;border-radius:16px;padding:14px;margin:0 0 9px}
</style></head><body>
<header><img class="hero" src="/app/hero.jpg" alt=""><div class="shade"></div>
<button type="button" onclick="pwaCheckUpdate()" style="position:absolute;top:10px;right:10px;z-index:3;background:#dc2626;color:#fff;border:2px solid #fff;border-radius:999px;padding:9px 16px;font-size:15px;font-weight:900;box-shadow:0 4px 14px rgba(0,0,0,.35)">🔄 تحديث</button>
<button type="button" onclick="pwaAiOpen()" style="position:absolute;top:10px;left:10px;z-index:3;background:#6d28d9;color:#fff;border:2px solid #fff;border-radius:999px;padding:9px 16px;font-size:15px;font-weight:900;box-shadow:0 4px 14px rgba(0,0,0,.35)">🤖 الذكاء الاصطناعي</button>
<div class="ttl"><h1 id="bizName">مغاسل نور السحاب</h1><p>اضغط المربعات لاختيار عدة قطع في نفس الشاشة</p></div></header>
<div id="pwaAiBox" style="display:none;position:fixed;inset:0;z-index:3000;background:rgba(4,45,70,.72);align-items:flex-end;justify-content:center">
<div style="background:#fff;border-radius:22px 22px 0 0;padding:18px;max-width:560px;width:100%;max-height:88vh;overflow:auto">
<div class="rowB"><h2 style="margin:0">🤖 مساعد نور السحاب</h2><button onclick="pwaAiClose()">✖ إغلاق</button></div>
<div class="meta">كلّمني بصوتك أو اكتب، وأرد عليك صوت. مثال: «كم سعر الثوب؟» أو «أبغا ثوبين غسيل وكوي».</div>
<div id="pwaAiLog" style="margin:10px 0;line-height:1.9"></div>
<div style="display:flex;gap:8px"><button id="pwaAiMic" onclick="pwaAiMic()" style="flex:1;background:#16a34a;color:#fff;border:0;border-radius:14px;padding:15px;font-size:18px;font-weight:900">🎙️ كلّمني</button></div>
<div style="display:flex;gap:8px;margin-top:8px"><input id="pwaAiIn" placeholder="اكتب سؤالك أو طلبك…" style="flex:1" onkeydown="if(event.key==='Enter')pwaAiSend()"><button class="primary" onclick="pwaAiSend()">إرسال</button></div>
</div></div>
<div id="sticky"></div><main id="app"><div class="empty">جارٍ تحميل الأصناف والأسعار…</div></main><nav id="nav"></nav>
<script>
var cfg=null,page='items',cat='الكل',query='',openMenu=null,msg='',msgOk=false;
var db;try{db=JSON.parse(localStorage.getItem('noorPwa')||'{}')}catch(e){db={}}
db.cart=db.cart||[];db.profile=db.profile||{};db.unsent=db.unsent||null;db.lastOrders=db.lastOrders||[];db.customer=db.customer||null;db.verification=db.verification||{};
var form={pickup:true,delivery:true,express:false,area:'',appt:'',notes:'',redeem:false};
function save(){try{localStorage.setItem('noorPwa',JSON.stringify(db))}catch(e){}}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function money(n){return (Math.round((+n||0)*100)/100).toLocaleString('en-US')+' ر.س'}
function services(){return (cfg&&cfg.services&&cfg.services.length)?cfg.services:[{id:'normal',name:'غسيل عادي',icon:'🫧'}]}
function svc(id){return services().filter(function(s){return s.id===id})[0]||services()[0]}
function priceOf(item,id){var p=item.prices||{};var v=+p[id]||0;return v>0?v:(+p.normal||0)}
function findItem(name){return ((cfg&&cfg.items)||[]).filter(function(i){return i.name===name})[0]}
function cartQty(name){return db.cart.filter(function(l){return l.piece===name}).reduce(function(a,l){return a+l.qty},0)}
function cartCount(){return db.cart.reduce(function(a,l){return a+l.qty},0)}
function cartTotal(){return db.cart.reduce(function(a,l){return a+l.qty*l.price},0)}
function imgSrc(item){var k=(item&&item.img)||'other';if(/^data:image/.test(k))return k;return '/app/img/'+encodeURIComponent(k)+'.jpg'}
function api(path,opts){opts=opts||{};opts.headers=Object.assign({'Content-Type':'application/json'},opts.headers||{});
 if(db.profile.phone)opts.headers['X-Phone']=db.profile.phone;
 return fetch(path,opts).then(function(r){return r.json().catch(function(){return{}}).then(function(d){if(!r.ok){var e=new Error(d.error||('خطأ '+r.status));e.code=d.code||'';e.status=r.status;throw e}return d})})}

/* تأكيد الرقم واتساب مرة واحدة بس (نفس برنامج الأندرويد) */
function verifyNormPhone(p){var n=String(p||'').replace(/[^0-9]/g,'');
 if(n.indexOf('00')===0)n=n.slice(2);
 if(/^05\\d{8}$/.test(n))n='966'+n.slice(1);else if(/^5\\d{8}$/.test(n))n='966'+n;return n}
function laundryWa(){var n=String((cfg&&cfg.bizPhone)||'0509443390').replace(/[^0-9]/g,'');
 if(/^05\\d{8}$/.test(n))return '966'+n.slice(1);if(/^5\\d{8}$/.test(n))return '966'+n;return n||'966509443390'}
function isPhoneVerified(phone){var v=db.verification||{};
 return !!((v.verifiedPhone&&verifyNormPhone(phone||db.profile.phone)===v.verifiedPhone)||
 (db.customer&&db.customer.verified&&verifyNormPhone(db.customer.phone)===verifyNormPhone(phone||db.profile.phone)))}
function verifyPending(){var v=db.verification||{};
 return v.status==='pending'&&v.code&&v.token&&verifyNormPhone(db.profile.phone)===v.phone&&
 (!v.expiresAt||new Date(v.expiresAt).getTime()>Date.now())}
function applyVerified(phone,at){db.verification.verifiedPhone=verifyNormPhone(phone);
 db.verification.verifiedAt=at||new Date().toISOString();db.verification.status='approved';
 db.verification.code='';db.verification.token='';save()}
function verifyHtml(){
 if(isPhoneVerified())return '<div class="ok">✅ رقمك مؤكد عند المغسلة، وتقدر تطلب على طول بدون تأكيد مرة ثانية.</div>';
 var v=db.verification||{};
 if(verifyPending()){
  return '<div class="card" style="border:2.5px solid #f59e0b;background:#fffbeb"><h2 style="margin-top:0">📲 تأكيد رقمك — '+(v.sent?'بانتظار اعتماد المغسلة ⏳':'باقي خطوة وحدة')+'</h2>'+
  '<div style="text-align:center">كود التأكيد<br><b style="font-size:40px;letter-spacing:6px;color:#b45309">'+esc(v.code)+'</b></div>'+
  '<div class="meta" style="font-size:15px">'+(v.sent?'وصلت رسالتك للمغسلة واتساب، والحالة تتحدث تلقائياً كل 10 ثوانٍ. سلتك محفوظة مثل ما هي.':'١) اضغط الزر الأخضر وبيفتح واتساب المغسلة والرسالة جاهزة بالكود.<br>٢) اضغط «إرسال» داخل واتساب.<br>٣) ارجع هنا واضغط «تم الإرسال».')+'</div>'+
  '<button class="wa full" onclick="openVerifyWhatsApp()">💬 '+(v.sent?'إعادة فتح واتساب':'فتح واتساب وإرسال الكود')+'</button><div style="height:8px"></div>'+
  (v.sent?'<button class="primary full" onclick="checkVerificationStatus(false)">🔄 تحديث الحالة الآن</button>'
         :'<button class="primary full" style="font-size:17px;padding:15px" onclick="markVerificationSent()">✅ تم الإرسال</button>')+
  '<div class="meta">التأكيد مرة واحدة بس، وبعدها تطلب على طول. الكود ينتهي بعد 30 دقيقة.</div></div>'}
 return '<div class="card" style="border:2.5px solid #25D366;background:#f0fdf4"><h2 style="margin-top:0">📲 أكّد رقمك واتساب — مرة واحدة بس</h2>'+
 '<div class="meta" style="font-size:15px">قبل أول طلب، أكّد رقم جوالك برسالة واتساب من رقمك أنت للمغسلة (بدون رسوم وبدون كود يوصلك). اكتب اسمك ورقم جوالك ثم اضغط الزر، وبيفتح واتساب والرسالة جاهزة — اضغط إرسال وارجع. بعد اعتماد المغسلة ما ينطلب منك التأكيد مرة ثانية أبداً.</div>'+
 '<button class="wa full" style="font-size:18px;padding:16px" onclick="startVerification()">💬 تأكيد رقمي واتساب الآن</button></div>'}
function openVerifyWhatsApp(){var v=db.verification||{};
 var text='تأكيد رقمي ✅\\nالكود: '+v.code+'\\nالاسم: '+(db.profile.name||v.name||'')+'\\nرقمي: '+(db.profile.phone||'')+'\\nأبغى أكّد رقمي في برنامج مغاسل نور السحاب (مرة واحدة بس)';
 window.location.href='https://wa.me/'+laundryWa()+'?text='+encodeURIComponent(text)}
function readNamePhone(){
 var g=function(id){var e=document.getElementById(id);return e?e.value.trim():''};
 var name=g('fName')||g('aName')||db.profile.name||'';
 var phone=(g('fPhone')||g('aPhone')||db.profile.phone||'').replace(/[^0-9+]/g,'');
 return{name:name,phone:phone}}
function startVerification(){
 var np=readNamePhone();
 if(!np.name){alert('اكتب اسمك أولاً ثم اضغط تأكيد رقمي');return}
 if(!/^0?5\\d{8}$/.test(np.phone.replace(/[\\s-]/g,''))){alert('اكتب رقم جوال صحيح يبدأ بـ 05 ثم اضغط تأكيد رقمي');return}
 db.profile.name=np.name;db.profile.phone=np.phone;save();
 if(isPhoneVerified(np.phone)){alert('رقمك مؤكد من قبل ✅ تقدر تطلب على طول');render();return}
 api('/api/customer/verify/start',{method:'POST',body:JSON.stringify({name:np.name,phone:np.phone})})
 .then(function(d){
  if(d.alreadyVerified||d.verified){applyVerified(np.phone,d.customer&&d.customer.verifiedAt);
   msg='✅ رقمك مؤكد عند المغسلة من قبل، تقدر تطلب على طول';msgOk=true;render();return}
  db.verification={status:'pending',phone:verifyNormPhone(np.phone),name:np.name,code:String(d.code),
   token:d.token||'',expiresAt:d.expiresAt||'',sent:false,createdAt:new Date().toISOString()};
  save();msg='📲 كود التأكيد '+d.code+' — أرسله واتساب للمغسلة ثم ارجع واضغط «تم الإرسال»';msgOk=true;render();
  setTimeout(openVerifyWhatsApp,450)})
 .catch(function(e){msg='⚠️ تعذر بدء التأكيد: '+e.message+' — تأكد من الإنترنت وحاول مرة ثانية';msgOk=false;render()})}
function markVerificationSent(){var v=db.verification||{};if(!verifyPending()){render();return}
 v.sent=true;v.sentAt=new Date().toISOString();save();render();
 api('/api/customer/verify/sent',{method:'POST',body:JSON.stringify({phone:db.profile.phone,token:v.token})}).catch(function(){});
 setTimeout(function(){checkVerificationStatus(true)},1500)}
function checkVerificationStatus(silent){
 if(!db.profile.phone)return Promise.resolve(false);
 var v=db.verification||{};
 return api('/api/customer/verify/status',{method:'POST',body:JSON.stringify({phone:db.profile.phone,token:v.token||''})})
 .then(function(d){
  if(d.verified){var was=isPhoneVerified();applyVerified(db.profile.phone,d.customer&&d.customer.verifiedAt);
   if(!was){msg='✅ تم تأكيد رقمك! الحين تقدر ترسل طلبك على طول، وما بينطلب منك التأكيد مرة ثانية.';msgOk=true}
   render();return true}
  if(d.status==='rejected'){db.verification.status='rejected';db.verification.sent=false;save();
   if(!silent){msg='⚠️ ما تم اعتماد التأكيد. تأكد إنك أرسلت الكود من نفس رقمك المسجل، واطلب كوداً جديداً.';msgOk=false}
   render();return false}
  if(d.status==='expired'){db.verification.status='expired';db.verification.sent=false;save();
   if(!silent){msg='⚠️ انتهى كود التأكيد (30 دقيقة). اضغط «تأكيد رقمي» وبيطلع لك كود جديد.';msgOk=false}
   render();return false}
  if(!silent){msg='⏳ لسا بانتظار اعتماد المغسلة، والحالة تتحدث تلقائياً هنا.';msgOk=true;render()}
  return false})
 .catch(function(){if(!silent){msg='⚠️ تعذر الاتصال بالمغسلة الحين، طلب التأكيد محفوظ عندك.';msgOk=false;render()}return false})}
setInterval(function(){if(document.visibilityState==='visible'&&verifyPending()&&db.verification.sent)checkVerificationStatus(true)},10000);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'&&verifyPending())checkVerificationStatus(true)});
function loadConfig(){return api('/api/config').then(function(d){cfg=d.config;if(cfg&&cfg.items)cfg.items=cfg.items.slice().sort(function(x,y){var px=x.pinned?0:1,py=y.pinned?0:1;if(px!==py)return px-py;return (x.order==null?9999:x.order)-(y.order==null?9999:y.order)});
 document.getElementById('bizName').textContent=cfg.bizName||'مغاسل نور السحاب';
 if(!form.area&&cfg.delivery&&cfg.delivery.areas&&cfg.delivery.areas[0])form.area=cfg.delivery.areas[0].name;
 render()}).catch(function(e){document.getElementById('app').innerHTML='<div class="err">تعذر تحميل الأسعار: '+esc(e.message)+'</div><button class="primary full" onclick="loadConfig()">حاول مرة ثانية</button>';renderNav()})}
function addItem(name){var it=findItem(name);if(!it)return;var l=db.cart.filter(function(x){return x.piece===name&&x.service==='normal'})[0];
 if(l)l.qty++;else db.cart.push({piece:name,img:it.img||'other',service:'normal',qty:1,price:priceOf(it,'normal')});save();render()}
function chgQty(idx,d){var l=db.cart[idx];if(!l)return;l.qty+=d;if(l.qty<=0)db.cart.splice(idx,1);save();render()}
function chgItemQty(name,d){var lines=db.cart.filter(function(l){return l.piece===name});
 if(d>0){if(lines.length){lines[lines.length-1].qty++;save();render()}else addItem(name);return}
 if(lines.length){var l=lines[lines.length-1];l.qty--;if(l.qty<=0)db.cart.splice(db.cart.indexOf(l),1);save();render()}}
function setService(idx,id,all){var apply=function(l){var it=findItem(l.piece);l.service=id;if(it)l.price=priceOf(it,id)};
 if(all)db.cart.forEach(apply);else if(db.cart[idx])apply(db.cart[idx]);openMenu=null;save();render()}
function svcMenuHtml(idx){var l=db.cart[idx];if(!l)return'';
 return '<div class="svcMenu">'+services().map(function(s){var it=findItem(l.piece);var p=it?priceOf(it,s.id):l.price;
  return '<div class="row"><button type="button" class="svc'+(l.service===s.id?' on':'')+'" onclick="setService('+idx+',\\''+s.id+'\\',false)">'+esc(s.icon||'')+' '+esc(s.name)+' — '+money(p)+'</button>'+
  '<button type="button" class="all" onclick="setService('+idx+',\\''+s.id+'\\',true)">تحديد الكل</button></div>'}).join('')+'</div>'}
function tileMenu(name){var idx=-1;db.cart.forEach(function(l,i){if(l.piece===name)idx=i});return idx}
function toggleMenu(key){openMenu=(openMenu===key?null:key);render()}
function itemsHtml(){var items=(cfg.items||[]).filter(function(i){return(cat==='الكل'||i.cat===cat)&&(!query||i.name.indexOf(query)>=0)});
 var cats=['الكل'];(cfg.items||[]).forEach(function(i){if(i.cat&&cats.indexOf(i.cat)<0)cats.push(i.cat)});
 var h='<button class="liveBtn" onclick="go(\\'live\\')">🗺️ تتبع مباشر لايف — وين وصل الموصل؟ 🔴</button>';
 h+='<input placeholder="🔍 ابحث عن صنف" value="'+esc(query)+'" oninput="query=this.value;renderItemsOnly()">';
 h+='<div class="chips">'+cats.map(function(c){return '<button class="'+(cat===c?'on':'')+'" onclick="cat=\\''+esc(c)+'\\';render()">'+esc(c)+'</button>'}).join('')+'</div>';
 h+='<div id="grid">'+items.map(function(it){var q=cartQty(it.name);var idx=tileMenu(it.name);var cur=idx>=0?db.cart[idx].service:'normal';
  return '<div class="tile'+(q?' sel':'')+'"><div class="hanger">🪝</div>'+(q?'<div class="qbadge">'+q+'</div>':'')+
  '<img src="'+imgSrc(it)+'" alt="" onerror="this.src=\\'/app/img/other.jpg\\'" onclick="addItem(\\''+esc(it.name)+'\\')">'+
  '<div class="nm">'+esc(it.name)+'</div><div class="pr">'+money(priceOf(it,cur))+'</div>'+
  '<div class="ctl"><button onclick="chgItemQty(\\''+esc(it.name)+'\\',1)">+</button><button onclick="chgItemQty(\\''+esc(it.name)+'\\',-1)">−</button></div>'+
  (idx>=0?'<div class="svcWrap"><button class="svcBtn" onclick="toggleMenu(\\'t'+idx+'\\')">'+esc(svc(cur).icon||'')+' '+esc(svc(cur).name)+' ▾</button>'+(openMenu==='t'+idx?svcMenuHtml(idx):'')+'</div>':'')+
  '</div>'}).join('')+'</div>';
 if(!items.length)h+='<div class="empty">ما فيه أصناف مطابقة</div>';
 return h}
function renderItemsOnly(){var g=document.getElementById('grid');if(g){var tmp=document.createElement('div');tmp.innerHTML=itemsHtml();var ng=tmp.querySelector('#grid');if(ng)g.replaceWith(ng);renderSticky()}}
function fee(){if(!form.pickup&&!form.delivery)return 0;var d=(cfg&&cfg.delivery)||{};var a=(d.areas||[]).filter(function(x){return x.name===form.area})[0];
 var f=a?+a.fee||0:0;if(form.pickup&&form.delivery)f=Math.round(f*1.5*100)/100;if(form.express)f+=+d.expressSurcharge||0;return f}
function redeemCalc(before){var pts=db.customer?+db.customer.points||0:0;var loy=(cfg&&cfg.loyalty)||{};
 var rp=Math.max(1,+loy.redeemPoints||100),rs=+loy.redeemSar||10;
 if(!form.redeem||pts<rp)return{points:0,discount:0};
 var use=Math.floor(pts/rp)*rp;var disc=Math.min(before,use/rp*rs);
 if(disc>=before)use=Math.ceil(before/rs)*rp;
 return{points:use,discount:Math.round(disc*100)/100}}
function cartHtml(){if(db.unsent)return '<div class="err">⚠️ عندك طلب لم يُرسل بعد</div><div class="card">'+orderSummary(db.unsent)+
  '<button class="green full" onclick="retryUnsent()">إعادة إرسال الطلب الآن</button><div style="height:8px"></div>'+
  '<button class="full" onclick="if(confirm(\\'حذف الطلب غير المرسل؟\\')){db.unsent=null;save();render()}">حذف الطلب غير المرسل</button></div>';
 if(!db.cart.length)return '<div class="empty">🧺 السلة فارغة<br><button class="primary" onclick="go(\\'items\\')">اختر الأصناف</button></div>';
 var sub=cartTotal(),f=fee(),before=sub+f,rd=redeemCalc(before),total=Math.max(0,before-rd.discount);
 var areas=((cfg.delivery||{}).areas)||[];
 var h='<h2>🧺 إتمام الطلب</h2><div class="card">'+db.cart.map(function(l,i){var it=findItem(l.piece)||l;
  return '<div class="line"><img src="'+imgSrc(it)+'" onerror="this.src=\\'/app/img/other.jpg\\'"><div class="inf"><div class="nm">'+esc(l.piece)+'</div>'+
  '<div class="svcWrap"><button class="svcBtn" onclick="toggleMenu(\\'c'+i+'\\')">'+esc(svc(l.service).icon||'')+' '+esc(svc(l.service).name)+' ▾</button>'+(openMenu==='c'+i?svcMenuHtml(i):'')+'</div>'+
  '<div class="meta">'+money(l.price)+' × '+l.qty+' = <b>'+money(l.price*l.qty)+'</b></div></div>'+
  '<div class="mini"><button onclick="chgQty('+i+',1)">+</button><b>'+l.qty+'</b><button onclick="chgQty('+i+',-1)">−</button></div></div>'}).join('')+'</div>';
 h+='<div class="card"><label>الاستلام والتوصيل</label><div class="tgl">'+
  '<button class="'+(form.pickup?'on':'')+'" onclick="form.pickup=!form.pickup;render()">🚚 استلام من البيت</button>'+
  '<button class="'+(form.delivery?'on':'')+'" onclick="form.delivery=!form.delivery;render()">🏠 توصيل للبيت</button></div>'+
  '<label>الحي / المنطقة</label><select onchange="form.area=this.value;render()">'+areas.map(function(a){return '<option '+(form.area===a.name?'selected':'')+' value="'+esc(a.name)+'">'+esc(a.name)+' — '+money(a.fee)+'</option>'}).join('')+'</select>'+
  '<div class="tgl"><button class="'+(form.express?'on':'')+'" onclick="form.express=!form.express;render()">⚡ توصيل مستعجل +'+money((cfg.delivery||{}).expressSurcharge||0)+'</button></div>'+
  '<label>الاسم</label><input id="fName" value="'+esc(db.profile.name||'')+'" placeholder="اسمك">'+
  '<label>رقم الجوال</label><input id="fPhone" inputmode="tel" value="'+esc(db.profile.phone||'')+'" placeholder="05xxxxxxxx">'+
  '<label>العنوان</label><input id="fAddr" value="'+esc(db.profile.address||'')+'" placeholder="الحي والشارع ورقم البيت">'+
  '<button class="full" onclick="getLocation()">📍 تحديد موقع بيتي</button><div class="meta" id="locMsg">'+(db.profile.coords?'✅ موقع البيت محفوظ':'')+'</div>'+
  '<label>موعد الاستلام (اختياري)</label><input id="fAppt" type="datetime-local" value="'+esc(form.appt)+'">'+
  '<label>ملاحظات</label><textarea id="fNotes" rows="2" placeholder="أي ملاحظة للمغسلة">'+esc(form.notes)+'</textarea>';
 var pts=db.customer?+db.customer.points||0:0;var loy=cfg.loyalty||{};
 if(pts>=(+loy.redeemPoints||100))h+='<div class="tgl"><button class="'+(form.redeem?'on':'')+'" onclick="form.redeem=!form.redeem;render()">⭐ استبدال نقاطي ('+pts+' نقطة)</button></div>';
 h+='<div class="tot"><span>المجموع</span><b>'+money(sub)+'</b></div><div class="tot"><span>رسوم الاستلام/التوصيل</span><b>'+money(f)+'</b></div>';
 if(rd.discount)h+='<div class="tot"><span>خصم النقاط ('+rd.points+')</span><b>−'+money(rd.discount)+'</b></div>';
 h+='<div class="tot big"><span>الإجمالي</span><span>'+money(total)+'</span></div>'+
  verifyHtml()+
  '<button class="green full" style="font-size:19px;padding:17px" onclick="submitOrder()">⚡ إرسال الطلب للمغسلة الآن</button>'+
  '<div class="note">تأكيد رقمك واتساب مرة واحدة بس قبل أول طلب، وبعدها تطلب على طول. الأسعار تقديرية والتأكيد النهائي من المغسلة.</div></div>';
 return h}
function orderSummary(o){return '<div class="meta">طلب '+esc(o.no||'')+' • '+(o.lines||[]).reduce(function(a,l){return a+l.qty},0)+' قطعة • '+money(o.total)+'<br>'+esc(o.status||'')+'</div>'}
function collectForm(){var g=function(id){var e=document.getElementById(id);return e?e.value.trim():''};
 db.profile.name=g('fName')||db.profile.name||'';db.profile.phone=g('fPhone').replace(/[^0-9+]/g,'')||db.profile.phone||'';
 db.profile.address=g('fAddr');form.appt=g('fAppt');form.notes=g('fNotes');save()}
function getLocation(){var m=document.getElementById('locMsg');
 if(!navigator.geolocation){if(m)m.textContent='المتصفح ما يدعم تحديد الموقع';return}
 if(m)m.textContent='جارٍ تحديد موقعك…';
 navigator.geolocation.getCurrentPosition(function(pos){db.profile.coords=pos.coords.latitude.toFixed(6)+','+pos.coords.longitude.toFixed(6);
  db.profile.locLink='https://maps.google.com/?q='+db.profile.coords;save();
  if(m)m.innerHTML='✅ تم تحديد موقع بيتك وحفظه';},function(){if(m)m.textContent='ما قدرنا نحدد الموقع، فعّل إذن الموقع من إعدادات سفاري وحاول مرة ثانية'},
  {enableHighAccuracy:true,timeout:15000})}
function submitOrder(){collectForm();
 if(!db.profile.name){alert('اكتب اسمك');return}
 if(!db.profile.phone||db.profile.phone.replace(/\\D/g,'').length<9){alert('اكتب رقم جوالك صحيح');return}
 if(!isPhoneVerified()){
  checkVerificationStatus(true).then(function(verified){
   if(verified){submitOrder();return}
   if(verifyPending()){msg=db.verification.sent?'⏳ طلب تأكيد رقمك بانتظار اعتماد المغسلة، سلتك محفوظة وأول ما يعتمدونه تقدر ترسل طلبك.':'📲 باقي ترسل كود التأكيد واتساب ثم تضغط «تم الإرسال».';msgOk=true;render();window.scrollTo(0,document.body.scrollHeight);return}
   if(confirm('قبل أول طلب لازم تأكيد رقم جوالك واتساب مرة واحدة بس 📲\\nبنفتح لك واتساب المغسلة ورسالة التأكيد جاهزة بالكود — اضغط إرسال وارجع واضغط «تم الإرسال». سلتك محفوظة.'))startVerification();
   else render()});
  return}
 var sub=cartTotal(),f=fee(),before=sub+f,rd=redeemCalc(before);
 var payload={name:db.profile.name,phone:db.profile.phone,lines:db.cart,fee:f,redeemPoints:rd.points,
  pickup:form.pickup,delivery:form.delivery,expressDelivery:form.express,area:form.area,
  address:db.profile.address||'',coords:db.profile.coords||'',locLink:db.profile.locLink||'',
  appt:form.appt,notes:form.notes};
 sendPayload(payload)}
function sendPayload(payload){msg='جارٍ إرسال طلبك…';msgOk=true;render();
 api('/api/customer/auth',{method:'POST',body:JSON.stringify({name:payload.name,phone:payload.phone})})
 .then(function(){return api('/api/customer/orders',{method:'POST',body:JSON.stringify(payload)})})
 .then(function(d){db.cart=[];db.unsent=null;db.customer=d.customer||db.customer;
  db.lastOrders=[d.order].concat(db.lastOrders.filter(function(o){return o.id!==d.order.id}));save();
  msg='✅ وصل طلبك للمغسلة، رقم الطلب '+d.order.no;msgOk=true;page='orders';refreshMe();render()})
 .catch(function(e){db.unsent=payload;save();msg=e.code==='verification_required'?'📲 أكّد رقم جوالك واتساب مرة واحدة أولاً — طلبك محفوظ «لم يُرسل بعد» وتقدر تعيد إرساله بعد الاعتماد':'⚠️ لم يُرسل الطلب بعد: '+e.message+' — محفوظ عندك وتقدر تعيد إرساله';msgOk=false;page='cart';render()})}
function retryUnsent(){if(!db.unsent)return;
 if(db.unsent.name)db.profile.name=db.unsent.name;
 if(db.unsent.phone)db.profile.phone=db.unsent.phone;save();
 if(!isPhoneVerified()){checkVerificationStatus(true).then(function(verified){
  if(verified)sendPayload(db.unsent);
  else{msg='📲 أكّد رقم جوالك واتساب مرة واحدة أولاً — طلبك محفوظ «لم يُرسل بعد»';msgOk=false;render()}});return}
 sendPayload(db.unsent)}
function refreshMe(){if(!db.profile.phone)return Promise.resolve();
 return api('/api/customer/me').then(function(d){db.customer=d.customer;db.lastOrders=d.orders||[];if(d.customer&&d.customer.verified)applyVerified(d.customer.phone,d.customer.verifiedAt);save();render()}).catch(function(){})}
/* دقة التتبع: مطابقة دقيقة للمرحلة المسجلة فعلاً، بدون استنتاج.
   قبول الطلب = تم تأكيد الطلب فقط. */
var STAGES=['تم استلام طلبك','تم تأكيد الطلب','المندوب في الطريق إليك','استلمنا قطعك','وصلت للمغسلة','قيد الغسيل','قيد الكوي','جاهز','في الطريق لتسليمك','تم التسليم'];
function stageIdx(o){var s=o.trackingStage||o.status||'';
 if(s==='بانتظار تأكيد المغسلة'||s==='تم استلام طلبك')return 0;
 if(s==='جديد'||s==='تم تأكيد الطلب'||s==='تم التعديل من الزبون'||s==='بانتظار الاستلام')return 1;
 if(s==='في الطريق للاستلام'||s==='المندوب في الطريق إليك')return 2;
 if(s==='تم الاستلام'||s==='استلم السائق'||s==='استلمنا قطعك')return 3;
 if(s==='وصلت للمغسلة'||s==='استلمت المغسلة'||s==='تم استلام الملابس'||s==='بانتظار تأكيد العدد')return 4;
 if(s==='قيد الغسيل'||s==='انتهى الغسيل')return 5;
 if(s==='قيد الكوي'||s==='انتهى الكوي')return 6;
 if(s==='جاهز'||s==='جاهز للتوصيل')return 7;
 if(s==='في الطريق للتوصيل'||s==='في الطريق للتسليم'||s==='في الطريق لتسليمك')return 8;
 if(s==='تم التسليم')return 9;
 return 0}
function stageTimes(o){var times={};(o.statusHistory||[]).forEach(function(h){
 var idx=stageIdx({status:h.status,trackingStage:h.trackingStage||''});
 if(times[idx]==null&&h.ts)times[idx]=h.ts});return times}
function liveDest(o){var m=String(o.coords||db.profile.coords||'').match(/(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
 return m?{lat:+m[1],lng:+m[2]}:{lat:24.739008,lng:46.667796}}
function havKm(a,b){var R=6371,r=Math.PI/180,dLa=(b.lat-a.lat)*r,dLn=(b.lng-a.lng)*r;
 var h=Math.sin(dLa/2)*Math.sin(dLa/2)+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dLn/2)*Math.sin(dLn/2);
 return Math.round(2*R*Math.asin(Math.sqrt(h))*10)/10}
function toggleMapStyle(){try{localStorage.setItem('mapStyle',(localStorage.getItem('mapStyle')||'sat')==='sat'?'street':'sat')}catch(e){}render()}
function liveHtml(){var active=(db.lastOrders||[]).filter(function(o){return o.status!=='ملغي'&&stageIdx(o)<9});
 var h='<h2>🗺️ تتبع مباشر لايف</h2><button class="primary full" onclick="refreshMe()">🔄 تحديث التتبع الآن</button><div style="height:9px"></div>';
 if(!db.profile.phone)h+='<div class="note">اكتب رقم جوالك في حسابي عشان تظهر طلباتك وتتبع الموصل.</div>';
 if(!active.length)return h+'<div class="liveHero"><span class="liveBadge">🔴 لايف</span> <span class="liveTitle">🗺️ تتبع مباشر لايف</span>'
  +'<div class="liveWait">⏳ بانتظار طلبك القادم…<br>أول ما تطلب ويخرج الموصل، بتظهر خريطته هنا مباشرة ويتحرك قدامك مع وقت الوصول المتوقع.</div>'
  +'<button class="primary full" onclick="go(\'items\')">🧺 اطلب الحين</button></div>';
 return h+active.map(function(o){var idx=stageIdx(o),dl=o.driverLocation||{};
  var sharing=!!(dl.sharing&&dl.lat!=null&&dl.lng!=null);
  var dest=liveDest(o),dist=sharing?havKm(dest,{lat:+dl.lat,lng:+dl.lng}):null;
  var eta=dist!=null?Math.max(1,Math.round(dist/30*60)):null;
  var age=dl.ts?Math.max(0,Math.round((Date.now()-new Date(dl.ts).getTime())/1000)):null;
  var ageTxt=age==null?'بانتظار الموقع':age<45?'الآن 🟢':age<120?'قبل دقيقة':'قبل '+Math.round(age/60)+' دقيقة';
  var bbox=sharing?[(+dl.lng-.02),(+dl.lat-.015),(+dl.lng+.02),(+dl.lat+.015)].join(','):'';
  var mapStyle=(function(){try{return localStorage.getItem('mapStyle')||'sat'}catch(e){return 'sat'}})();
  var map=sharing?'<div style="position:relative"><iframe class="liveMap" loading="lazy" src="https://maps.google.com/maps?q='+dl.lat+','+dl.lng+'&t='+(mapStyle==='sat'?'k':'m')+'&z=15&output=embed"></iframe><button onclick="toggleMapStyle()" style="position:absolute;top:8px;left:8px;background:#111827;color:#fff;border:2px solid #fff;border-radius:999px;padding:7px 13px;font-weight:900">'+(mapStyle==='sat'?'🗺️ شوارع':'🛰️ قمر صناعي')+'</button></div>'
   :'<div class="liveWait">'+(idx===2||idx===8?'🚚 الموصل في الطريق إليك<br>بانتظار مشاركة موقعه المباشر…':'⏳ بانتظار خروج الموصل ومشاركة موقعه المباشر…<br>طلبك في مرحلة: '+esc(STAGES[idx]))
   +'<br>بتظهر الخريطة اللايف هنا أول ما يبدأ يشارك موقعه، وبتتحدث كل 10 ثوانٍ.</div>';
  var pct=Math.round((idx+1)/STAGES.length*100);
  return '<div class="liveHero"><div class="rowB"><span class="liveBadge">🔴 لايف</span><span class="liveTitle">'+(sharing||idx===2||idx===8?'🚚 الموصل في الطريق':'🗺️ تتبع مباشر لايف')+'</span></div>'
  +'<div class="liveSub">طلب #'+esc(o.no)+' • '+esc(STAGES[idx])+(dl.driverName?' • الموصل: '+esc(dl.driverName):'')+'</div>'
  +map
  +'<div class="liveStats"><div class="liveStat"><div class="k">⏱️ الوصول المتوقع</div><div class="v">'+(eta!=null?eta+' دقيقة':'—')+'</div></div>'
  +'<div class="liveStat"><div class="k">📏 المسافة عنك</div><div class="v">'+(dist!=null?dist+' كم':'—')+'</div></div>'
  +'<div class="liveStat"><div class="k">🕐 آخر تحديث للموقع</div><div class="v">'+ageTxt+'</div></div></div>'
  +(sharing?'<a href="https://maps.google.com/?q='+dl.lat+','+dl.lng+'" target="_blank"><button class="primary full">🗺️ افتح موقع الموصل في خرائط Google</button></a>':'')
  +'<div class="prog"><i style="width:'+pct+'%"></i></div>'
  +STAGES.map(function(st,i){var tm=stageTimes(o)[i];
    return '<div class="tlStep '+(i<idx?'done':i===idx?'now':'')+'"><div class="tlDot">'+(i<idx?'✓':i===idx?'●':'○')+'</div><div class="st">'+st+(i===idx?' — ملابسك هنا الآن 📍':'')+(tm?'<div class="meta">'+esc(new Date(tm).toLocaleString('ar'))+'</div>':'')+'</div></div>'}).join('')
  +'</div>'}).join('')
  +'<div class="meta">يتحدث موقع الموصل والمراحل تلقائياً كل 10 ثوانٍ وأنت فاتح البرنامج. الخريطة تتحرك إذا الموصل يشارك موقعه وبرنامجه مفتوح وبإذن الموقع وGPS وإنترنت.</div>'}
function ordersHtml(){var h='<button class="liveBtn" onclick="go(\\'live\\')">🗺️ تتبع مباشر لايف 🔴</button><div class="rowB"><h2>👕 طلباتي وتتبع ملابسي</h2><button onclick="refreshMe()">🔄 تحديث</button></div>';
 if(!db.profile.phone)h+='<div class="note">اكتب رقم جوالك في حسابي عشان تظهر طلباتك ونقاطك.</div>';
 if(db.unsent)h+='<div class="err">⚠️ عندك طلب لم يُرسل بعد <button onclick="go(\\'cart\\')">إعادة الإرسال</button></div>';
 if(!db.lastOrders.length)return h+'<div class="empty">ما عندك طلبات بعد</div>';
 return h+db.lastOrders.map(function(o){var idx=stageIdx(o);var pct=Math.round((idx+1)/STAGES.length*100);
  var dl=o.driverLocation;var live='';
  if(dl&&dl.lat&&dl.lng)live='<div class="note">🚚 الموصل في الطريق — آخر تحديث '+esc(new Date(dl.ts||dl.updatedAt||Date.now()).toLocaleTimeString('ar'))+
   '<br><a href="https://maps.google.com/?q='+dl.lat+','+dl.lng+'" target="_blank">📍 وين وصل الموصل؟ افتح الخريطة</a></div>';
  return '<div class="card"><div class="rowB"><b>طلب #'+esc(o.no)+'</b><span>'+money(o.total)+'</span></div>'+
  '<div class="meta">'+esc(o.status||'')+(o.estimatedReadyAt?' • جاهز تقريباً '+esc(new Date(o.estimatedReadyAt).toLocaleString('ar')):'')+'</div>'+
  '<div class="prog"><i style="width:'+pct+'%"></i></div>'+
  STAGES.map(function(s,i){var tm=stageTimes(o)[i];
   return '<div class="tlStep '+(i<idx?'done':i===idx?'now':'')+'"><div class="tlDot">'+(i<idx?'✓':i===idx?'●':'○')+'</div><div class="st">'+s+(tm?'<div class="meta">'+esc(new Date(tm).toLocaleString('ar'))+'</div>':'')+'</div></div>'}).join('')+
  live+'<div class="meta">'+(o.lines||[]).map(function(l){return esc(l.piece)+' ×'+l.qty}).join('، ')+'</div></div>'}).join('')}
function pointsHtml(){var c=db.customer||{};var pts=+c.points||0;var loy=(cfg&&cfg.loyalty)||{};
 var rp=+loy.redeemPoints||100,rs=+loy.redeemSar||10;
 var h='<div class="loyal"><div>⭐ نقاطي</div><div class="pts">'+pts+'</div><div>نقطة = رصيد '+money(Math.floor(pts/rp)*rs)+'</div>'+
 '<div class="meta" style="color:#fff">غسيل بـ100 ريال يجمع رصيد 10 ريال</div></div>';
 if(!db.profile.phone)h+='<div class="note">اكتب رقم جوالك في حسابي عشان تظهر نقاطك.</div>';
 h+='<button class="primary full" onclick="refreshMe()">🔄 تحديث النقاط</button>';
 var hist=c.pointsHistory||[];
 if(hist.length)h+='<div class="card"><h2>سجل النقاط</h2>'+hist.map(function(x){
  return '<div class="rowB" style="padding:8px 0;border-bottom:1px solid #e2eef5"><span>'+esc(x.reason||x.kind||'')+'<div class="meta">'+esc(new Date(x.ts).toLocaleString('ar'))+'</div></span><b style="color:'+(x.delta>0?'#0e9f5a':'#c0392b')+'">'+(x.delta>0?'+':'')+x.delta+'</b></div>'}).join('')+'</div>';
 return h}
function accountHtml(){var standalone=window.navigator.standalone||window.matchMedia('(display-mode: standalone)').matches;
 return '<h2>👤 حسابي</h2><div class="card"><label>الاسم</label><input id="aName" value="'+esc(db.profile.name||'')+'">'+
 '<label>رقم الجوال</label><input id="aPhone" inputmode="tel" value="'+esc(db.profile.phone||'')+'" placeholder="05xxxxxxxx">'+
 '<label>عنوان البيت</label><input id="aAddr" value="'+esc(db.profile.address||'')+'">'+
 '<button class="full" onclick="getLocation()">📍 تحديد موقع البيت</button><div class="meta" id="locMsg">'+(db.profile.coords?'✅ موقع البيت محفوظ':'')+'</div>'+
 '<button class="primary full" onclick="saveAccount()">حفظ وتحديث طلباتي ونقاطي</button></div>'+verifyHtml()+
 '<div class="card"><h2>📱 تثبيت البرنامج على الآيفون</h2>'+
 (standalone?'<div class="ok">✅ البرنامج مثبّت على شاشتك الرئيسية</div>':
 '<div class="note">1) افتح هذا الرابط في متصفح <b>Safari</b><br>2) اضغط زر <b>المشاركة</b> ⬆️ تحت الشاشة<br>3) اختر <b>«إضافة إلى الشاشة الرئيسية»</b><br>4) اضغط <b>«إضافة»</b> وبيظهر البرنامج بأيقونته مثل أي تطبيق</div>')+
 '<a href="https://wa.me/966'+esc(String((cfg&&cfg.bizPhone)||'0509443390').replace(/^0/,''))+'"><button class="wa full">💬 تواصل واتساب مع المغسلة</button></a></div>'}
function saveAccount(){db.profile.name=document.getElementById('aName').value.trim();
 db.profile.phone=document.getElementById('aPhone').value.replace(/[^0-9+]/g,'');
 db.profile.address=document.getElementById('aAddr').value.trim();save();msg='✅ انحفظ حسابك';msgOk=true;refreshMe();render()}
function go(p){page=p;openMenu=null;window.scrollTo(0,0);render();if(p==='orders'||p==='live'||p==='points')refreshMe()}
function renderSticky(){var st=document.getElementById('sticky');var n=cartCount();
 if(page==='items'&&n){st.style.display='flex';st.innerHTML='<div class="inf">اخترت '+n+' قطعة<br>المجموع '+money(cartTotal())+'</div><button onclick="go(\\'cart\\')">إتمام الطلب</button>'}
 else st.style.display='none'}
function renderNav(){var n=cartCount();
 document.getElementById('nav').innerHTML=
 '<button class="'+(page==='items'?'on':'')+'" onclick="go(\\'items\\')">🏠<br>الرئيسية</button>'+
  '<button class="'+(page==='orders'?'on':'')+'" onclick="go(\\'orders\\')">👕<br>طلباتي</button>'+
 '<button class="'+(page==='live'?'on':'')+'" onclick="go(\\'live\\')">🗺️<br>تتبع لايف</button>'+
 '<button class="gold" onclick="go(\\'cart\\')">🧺<br>السلة'+(n?'<span class="bdg">'+n+'</span>':'')+'</button>'+
 '<button class="'+(page==='points'?'on':'')+'" onclick="go(\\'points\\')">⭐<br>نقاطي</button>'+
 '<button class="'+(page==='account'?'on':'')+'" onclick="go(\\'account\\')">👤<br>حسابي</button>'}
function render(){if(!cfg){renderNav();return}
 var h=msg?'<div class="'+(msgOk?'ok':'err')+'">'+esc(msg)+'</div>':'';
 if(page==='items')h+=itemsHtml();else if(page==='cart')h+=cartHtml();
 else if(page==='orders')h+=ordersHtml();else if(page==='live')h+=liveHtml();else if(page==='points')h+=pointsHtml();else h+=accountHtml();
 document.getElementById('app').innerHTML=h;renderNav();renderSticky()}
document.addEventListener('click',function(e){if(openMenu&&!e.target.closest('.svcWrap')){openMenu=null;render()}});
if('serviceWorker' in navigator)navigator.serviceWorker.register('/app/sw.js').catch(function(){});
loadConfig();if(db.profile.phone)setTimeout(function(){refreshMe();checkVerificationStatus(true)},800);
setInterval(function(){if(page==='orders'||page==='live')refreshMe()},4000);

/* v1.32 iPhone: زر تحديث + ذكاء صوتي أعلى الصفحة */
function pwaCheckUpdate(){
  /* فوري بدون تأكيد معلّق: نسخة الآيفون تتحدث تلقائياً */
  try{if(window.caches&&caches.keys)caches.keys().then(function(ks){ks.forEach(function(k){caches.delete(k)})})}catch(e){}
  location.replace(location.pathname+'?v='+Date.now());
}
function pwaAiOpen(){var b=document.getElementById('pwaAiBox');b.style.display='flex';
  if(!document.getElementById('pwaAiLog').innerHTML)pwaAiSay('هلا وغلا بك في مغاسل نور السحاب 🧺 اضغط «كلّمني» وقل طلبك، مثال: أبغا ثوبين غسيل وكوي، أو اسألني عن الأسعار والنقاط وحالة طلبك.');}
function pwaAiClose(){document.getElementById('pwaAiBox').style.display='none';try{speechSynthesis.cancel()}catch(e){}}
function pwaAiLog(who,text){var l=document.getElementById('pwaAiLog');
  l.innerHTML+='<div style="background:'+(who==='me'?'#e0f2fe':'#f0fdf4')+';border-radius:14px;padding:10px 12px;margin:6px 0"><b>'+(who==='me'?'أنت':'🤖 الذكاء')+':</b> '+esc(text)+'</div>';
  l.scrollTop=l.scrollHeight;}
function pwaAiSay(text){pwaAiLog('bot',text);
  try{var u=new SpeechSynthesisUtterance(text);u.lang='ar-SA';speechSynthesis.cancel();speechSynthesis.speak(u)}catch(e){}}
function pwaAiAnswer(raw){
  var t=String(raw||'').trim();if(!t)return;
  pwaAiLog('me',t);
  var items=(cfg&&cfg.items)||[];
  // طلب بالصوت: صنف + عدد
  var added=[];
  items.forEach(function(it){
    if(t.indexOf(it.name)>-1){
      var qty=1;var m=t.match(new RegExp('(\\d+)\\s*'+it.name))||t.match(new RegExp(it.name+'\\s*(\\d+)'));
      if(m)qty=Math.min(50,+m[1]||1);
      if(/ثوبين|شماغين|عبايتين|قطعتين/.test(t)&&qty===1)qty=2;
      var svcId=/كوي/.test(t)&&/غسيل/.test(t)?'wash_iron':(/كوي/.test(t)?'ironing':'normal');
      var price=priceOf(it,svcId);
      var line=db.cart.filter(function(l){return l.piece===it.name&&l.service===svcId})[0];
      if(line)line.qty+=qty;else db.cart.push({piece:it.name,service:svcId,qty:qty,price:price});
      added.push(it.name+' × '+qty);
    }});
  if(added.length&&/ابغا|أبغا|ابغى|أبغى|طلب|ضيف|أضيف/.test(t)){save();render();
    pwaAiSay('تمام ✅ أضفت لسلتك: '+added.join('، ')+'. المجموع '+money(cartTotal())+'. اضغط إغلاق وكمل إتمام الطلب من السلة.');return;}
  var priced=items.filter(function(it){return t.indexOf(it.name)>-1})[0];
  if(priced){pwaAiSay('سعر '+priced.name+' غسيل عادي '+money(priceOf(priced,'normal'))+'، وغسيل وكوي '+money(priceOf(priced,'wash_iron'))+'.');return;}
  if(/نقاط|نقطه|نقطة/.test(t)){var pts=(db.customer&&db.customer.points)||0;
    pwaAiSay('عندك '+pts+' نقطة. كل غسيل بـ100 ريال يجمع لك رصيد نقاط 10 ريال.');return;}
  if(/طلب|حاله|حالة|وين|جاهز/.test(t)){var o=(db.lastOrders||[])[0];
    pwaAiSay(o?('آخر طلب لك حالته: '+(o.trackingStage||o.status||'قيد المعالجة')+'. التفاصيل في تبويب طلباتي.'):'ما عندك طلبات ظاهرة الحين. اطلب من الرئيسية وبتابعك هنا.');return;}
  if(/توصيل|رسوم|استلام/.test(t)){pwaAiSay('عندنا استلام وتوصيل من البيت، والرسوم تظهر لك في إتمام الطلب حسب الحي قبل ما ترسل.');return;}
  if(/سعر|اسعار|أسعار|كم/.test(t)){pwaAiSay('الأسعار ظاهرة تحت كل صنف في الرئيسية، واسألني عن صنف بعينه مثل: كم سعر الثوب؟');return;}
  pwaAiSay('سمعتك، بس ما فهمت طلبك زين. جرّب: «أبغا ثوبين غسيل وكوي» أو «كم سعر العباية؟»، أو كلّم المغسلة واتساب من حسابي.');
}
function pwaAiSend(){var i=document.getElementById('pwaAiIn');var v=i.value;i.value='';pwaAiAnswer(v)}
function pwaAiMic(){
  var SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){pwaAiSay('التعرف الصوتي ما يشتغل في هذا المتصفح، اكتب طلبك في المربع تحت.');return;}
  var r=new SR();r.lang='ar-SA';r.interimResults=false;
  var b=document.getElementById('pwaAiMic');b.textContent='🎙️ أسمعك الحين… قل طلبك';
  r.onresult=function(e){b.textContent='🎙️ كلّمني';pwaAiAnswer(e.results[0][0].transcript)};
  r.onerror=function(){b.textContent='🎙️ كلّمني';pwaAiSay('ما سمعت كلام واضح، جرّب مرة ثانية أو اكتب طلبك.')};
  r.onend=function(){b.textContent='🎙️ كلّمني'};
  try{r.start()}catch(e){b.textContent='🎙️ كلّمني'}
}
</script></body></html>`;
}
module.exports = { manifest, sw, pwaHtml };
