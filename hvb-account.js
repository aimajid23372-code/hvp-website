/* =========================================================
   HVB Account + Global Menu (nextgen-style)
   - সব পেজে একই হেডার মেনু (ড্রয়ার)
   - লগইন/সাইন আপ/প্রোফাইল/সাইন আউট
   - লগইন ছাড়া কোনো কেনার ধাপে গেলে আগে লগইন চাইবে
   ========================================================= */
(function () {
  'use strict';

  /* শুধু পুরোনো প্রোডাকশন alias (hvb1.vercel.app) এলে আসল ডোমেইনে পাঠাও; Vercel Preview URL-এ রিডাইরেক্ট করবে না */
  var HVB_HOME = 'https://www.hypervisionbd.com';
  if (/^hvb1\.vercel\.app$/i.test(location.hostname)) {
    location.replace(HVB_HOME + location.pathname + location.search + location.hash);
    return;
  }

  var CFG_URL = '/api/my-access?config=1';
  var SB_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';

  var HVB = (window.HVBAuth = {
    sb: null,
    session: null,
    user: null,
    ready: false,
    _waiters: [],
  });

  /* ---------------- স্টাইল ---------------- */
  var css = `
  .hvb-acc-actions{ display:flex; align-items:center; gap:10px; }
  .hvb-acc-login{
    background:transparent; border:1px solid var(--line,#242C42); color:var(--text,#EAF0FF);
    padding:9px 16px; border-radius:9px; font-size:.9em; font-weight:600; cursor:pointer;
    font-family:inherit; white-space:nowrap;
  }
  .hvb-acc-login:hover{ border-color:var(--cyan,#5EEAD4); color:var(--cyan,#5EEAD4); }
  .hvb-acc-signup{
    background:linear-gradient(90deg,var(--cyan,#5EEAD4),var(--violet,#A78BFA));
    color:#0A0D14; border:none; padding:9px 17px; border-radius:9px;
    font-size:.9em; font-weight:700; cursor:pointer; font-family:inherit; white-space:nowrap;
  }
  .hvb-avatar{
    width:38px; height:38px; border-radius:50%; cursor:pointer; overflow:hidden;
    background:linear-gradient(135deg,var(--cyan,#5EEAD4),var(--violet,#A78BFA));
    color:#0A0D14; font-weight:800; font-size:.95em; border:none;
    display:flex; align-items:center; justify-content:center; font-family:inherit;
  }
  .hvb-avatar img{ width:100%; height:100%; object-fit:cover; }
  .hvb-menu-btn{
    background:var(--surface,#131826); border:1px solid var(--line,#242C42); color:var(--text,#EAF0FF);
    width:40px; height:40px; border-radius:10px; cursor:pointer; font-size:1.15em; line-height:1;
    display:flex; align-items:center; justify-content:center; font-family:inherit;
  }
  .hvb-menu-btn:hover{ border-color:var(--cyan,#5EEAD4); }

  .hvb-scrim{
    position:fixed; inset:0; background:rgba(4,6,12,.66); backdrop-filter:blur(3px);
    opacity:0; pointer-events:none; transition:opacity .22s ease; z-index:120;
  }
  .hvb-scrim.open{ opacity:1; pointer-events:auto; }

  .hvb-drawer{
    position:fixed; top:0; right:0; height:100%; width:330px; max-width:88vw; z-index:130;
    background:var(--bg-2,#0D1119); border-left:1px solid var(--line,#242C42);
    transform:translateX(104%); transition:transform .26s cubic-bezier(.4,0,.2,1);
    display:flex; flex-direction:column; overflow-y:auto;
    font-family:'Hind Siliguri',sans-serif; color:var(--text,#EAF0FF);
  }
  .hvb-drawer.open{ transform:translateX(0); }
  .hvb-drawer-top{
    display:flex; align-items:center; justify-content:space-between;
    padding:16px 18px; border-bottom:1px solid var(--line,#242C42);
  }
  .hvb-drawer-top b{ font-family:'Sora',sans-serif; font-size:.95em; letter-spacing:.03em; }
  .hvb-x{
    background:transparent; border:none; color:var(--muted,#8891A8);
    font-size:1.25em; cursor:pointer; line-height:1; padding:4px 6px; font-family:inherit;
  }
  .hvb-x:hover{ color:var(--text,#EAF0FF); }

  .hvb-userblock{ padding:18px; border-bottom:1px solid var(--line,#242C42); }
  .hvb-userrow{ display:flex; align-items:center; gap:12px; }
  .hvb-userrow .av{
    width:44px; height:44px; border-radius:50%; flex:0 0 44px; overflow:hidden;
    background:linear-gradient(135deg,var(--cyan,#5EEAD4),var(--violet,#A78BFA));
    color:#0A0D14; font-weight:800; display:flex; align-items:center; justify-content:center;
  }
  .hvb-userrow .av img{ width:100%; height:100%; object-fit:cover; }
  .hvb-userrow .who{ min-width:0; }
  .hvb-userrow .who b{ display:block; font-size:.95em; }
  .hvb-userrow .who span{
    display:block; font-size:.78em; color:var(--muted,#8891A8);
    overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:200px;
  }
  .hvb-guest p{ color:var(--muted,#8891A8); font-size:.85em; margin:0 0 14px; }
  .hvb-guest b{ display:block; font-family:'Sora',sans-serif; margin-bottom:6px; }
  .hvb-guest .row{ display:flex; gap:10px; }
  .hvb-guest .row button{ flex:1; }

  .hvb-nav{ display:block; padding:12px 10px 4px; }
  .hvb-nav h6{ margin:0; font-family:inherit;
    font-size:.68em; letter-spacing:.14em; text-transform:uppercase;
    color:var(--muted,#8891A8); padding:12px 12px 6px; font-weight:600;
  }
  .hvb-nav a{
    display:flex; align-items:center; gap:11px; padding:11px 12px; border-radius:9px;
    font-size:.93em; color:#c9d2e6; text-decoration:none;
  }
  .hvb-nav a i{ font-style:normal; width:20px; text-align:center; opacity:.9; }
  .hvb-nav a:hover{ background:var(--surface,#131826); color:var(--text,#EAF0FF); }
  .hvb-nav a.active{ background:rgba(94,234,212,.10); color:var(--cyan,#5EEAD4); }
  .hvb-drawer-foot{ margin-top:auto; padding:14px 18px 22px; border-top:1px solid var(--line,#242C42); }
  .hvb-signout{
    width:100%; background:transparent; border:1px solid var(--line,#242C42);
    color:#ff9b9b; padding:11px; border-radius:9px; font-size:.9em; font-weight:600;
    cursor:pointer; font-family:inherit;
  }
  .hvb-signout:hover{ border-color:#ff9b9b; }
  .hvb-drawer-foot small{ display:block; color:var(--muted,#8891A8); font-size:.74em; margin-top:12px; text-align:center; }
  .hvb-request-link{color:var(--cyan,#5EEAD4)!important;background:rgba(94,234,212,.07)}
  .hvb-request-overlay{position:fixed;inset:0;z-index:160;display:none;align-items:center;justify-content:center;padding:18px;background:rgba(4,6,12,.76);backdrop-filter:blur(5px)}
  .hvb-request-overlay.open{display:flex}.hvb-request-box{width:min(520px,100%);background:var(--bg-2,#0D1119);border:1px solid var(--line,#242C42);border-radius:12px;box-shadow:0 24px 70px rgba(0,0,0,.5);overflow:hidden}
  .hvb-request-head{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:start;padding:18px;border-bottom:1px solid var(--line,#242C42)}
  .hvb-request-head h2{margin:0 0 4px;font:700 1.15em 'Sora',sans-serif}.hvb-request-head p{margin:0;color:var(--muted,#8891A8);font-size:.82em}
  .hvb-request-form{padding:18px}.hvb-request-form label{display:block;margin:0 0 6px;color:#c9d2e6;font-size:.8em;font-weight:600}.hvb-request-form input,.hvb-request-form textarea{box-sizing:border-box;width:100%;margin:0 0 14px;padding:12px 13px;border:1px solid var(--line,#242C42);border-radius:8px;background:var(--surface,#131826);color:var(--text,#EAF0FF);font:inherit;font-size:16px}.hvb-request-form textarea{min-height:96px;resize:vertical}.hvb-request-form input:focus,.hvb-request-form textarea:focus{outline:0;border-color:var(--cyan,#5EEAD4);box-shadow:0 0 0 3px rgba(94,234,212,.1)}
  .hvb-request-actions{display:flex;justify-content:flex-end;align-items:center;gap:10px}.hvb-request-state{margin-right:auto;color:var(--muted,#8891A8);font-size:.82em}.hvb-request-submit:disabled{opacity:.6;cursor:not-allowed}
  .hvb-request-spin{display:inline-block;width:16px;height:16px;border:2px solid rgba(8,13,24,.28);border-top-color:#081018;border-radius:50%;animation:hvbReqSpin .7s linear infinite}@keyframes hvbReqSpin{to{transform:rotate(360deg)}}
  .hvb-wa-float{
    position:fixed; right:16px; bottom:96px; z-index:110;
    display:flex; align-items:center; gap:8px;
    background:#25D366; color:#062b13; font-weight:700; font-size:.85em;
    padding:11px 16px; border-radius:999px; text-decoration:none;
    box-shadow:0 6px 24px rgba(37,211,102,.35);
    font-family:'Hind Siliguri',sans-serif; border:none;
  }
  .hvb-wa-float:hover{ transform:translateY(-2px); }
  .hvb-wa-float svg{ width:18px; height:18px; }
  @media (max-width:520px){.hvb-userblock{padding:14px 16px}.hvb-guest p{display:none}.hvb-nav{padding-top:7px}.hvb-nav h6{padding-top:9px}.hvb-nav a{padding:10px 12px}.hvb-drawer-foot{padding-top:10px}.hvb-request-overlay{align-items:flex-end;padding:0}.hvb-request-box{border-radius:12px 12px 0 0}.hvb-request-actions{display:grid;grid-template-columns:1fr 1fr}.hvb-request-state{grid-column:1/-1;margin:0}.hvb-request-actions button{width:100%} }

  /* === HVB MOBILE-FIRST CLEAN POLISH === */
  html, body { max-width: 100vw; overflow-x: hidden; }
  .hvb-hidden { display: none !important; }
  .no-scrollbar::-webkit-scrollbar { display: none; }
  .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
  @media (max-width: 640px) {
    header.glass-nav .max-w-7xl {
      height: 60px !important;
      padding-left: 12px !important;
      padding-right: 12px !important;
      gap: 8px !important;
    }
    header.glass-nav a[href="/"] {
      gap: 8px !important;
      min-width: 0;
    }
    header.glass-nav a[href="/"] > div:first-child {
      width: 34px !important;
      height: 34px !important;
    }
    header.glass-nav .font-display {
      font-size: 0.92rem !important;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 155px;
    }
    header.glass-nav .enroll-trigger {
      display: none !important;
    }
    .hvb-acc-actions { gap: 6px !important; }
    .hvb-acc-login {
      display: inline-flex;
      padding: 6px 11px !important;
      font-size: 0.78rem !important;
      border-radius: 9px !important;
    }
    .hvb-avatar {
      width: 34px !important;
      height: 34px !important;
      font-size: 0.84em !important;
    }
    .hvb-menu-btn {
      width: 36px !important;
      height: 36px !important;
    }
    /* Make floating Messenger button compact on mobile */
    a[href*="m.me/hypervisionbangla"].fixed {
      bottom: 16px !important;
      right: 14px !important;
      padding: 10px 14px !important;
      font-size: 12px !important;
    }
  }
  `;
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  /* ---------------- হেল্পার ---------------- */
  function here() {
    var last = location.pathname.split('/').pop() || '';
    last = last.replace(/\.html$/i, '');
    return last || 'index';
  }
  function nextParam() {
    return encodeURIComponent(here() + location.search + location.hash);
  }
  function esc(s) {
    return String(s || '').replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function ic(d) {
    return (
      '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" ' +
      'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'
    );
  }
  var IC = {
    home: ic('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.8V21h14V9.8"/>'),
    cap: ic('<path d="M2 8l10-4 10 4-10 4L2 8z"/><path d="M6 10.5V17c0 1.5 2.7 3 6 3s6-1.5 6-3v-6.5"/>'),
    gift: ic('<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12h18M12 8v13"/><path d="M12 8s-1-4-4-4a2.4 2.4 0 0 0 0 4zM12 8s1-4 4-4a2.4 2.4 0 0 1 0 4z"/>'),
    book: ic('<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5V5.5"/>'),
    star: ic('<path d="M12 3.6l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 17l-5.3 2.8 1.1-5.9L3.5 9.8l5.9-.8z"/>'),
    coin: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.4 9.4h4a1.9 1.9 0 0 1 0 3.8h-3.8a1.9 1.9 0 0 0 0 3.8h4.4"/>'),
    chart: ic('<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 17v-5M12.5 17V8M17 17v-8"/>'),
    info: ic('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.1"/>'),
    mail: ic('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5 12 13l8.5-6.5"/>'),
    doc: ic('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'),
    request: ic('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>'),
    chat: ic('<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z"/>'),
  };

  var LINKS = [
    { g: 'শেখা', items: [
      ['index', IC.home, 'হোম'],
      ['courses', IC.cap, 'কোর্সসমূহ'],
      ['free-lesson', IC.gift, 'ফ্রি লেসন'],
      ['my-courses', IC.book, 'আমার কোর্স'],
      ['request-course', IC.request, 'Request a Course', 'request'],
    ]},
    { g: 'আরও', items: [
      ['https://chat.whatsapp.com/J3OFu9XaZWPFQktnSFzjV0', IC.chat, 'WhatsApp Group (ফ্রি)', 'ext'],
      ['reviews', IC.star, 'শিক্ষার্থীদের রিভিউ'],
      ['affiliate-dashboard', IC.coin, 'অ্যাফিলিয়েট'],
      ['contact', IC.mail, 'যোগাযোগ'],
    ]},
    { g: 'তথ্য', items: [
      ['about', IC.info, 'আমাদের সম্পর্কে'],
      ['refund', IC.doc, 'এক্সেস ও রিফান্ড পলিসি'],
    ]},
  ];

  /* ---------------- UI তৈরি ---------------- */
  var scrim, drawer, actions;

  function buildDrawer() {
    scrim = document.createElement('div');
    scrim.className = 'hvb-scrim';
    scrim.addEventListener('click', closeDrawer);

    drawer = document.createElement('aside');
    drawer.className = 'hvb-drawer';
    drawer.setAttribute('aria-label', 'মেনু');

    var nav = '';
    LINKS.forEach(function (grp) {
      nav += '<h6>' + grp.g + '</h6>';
      grp.items.forEach(function (it) {
        nav +=
          '<a href="' + (it[3] === 'request' ? '#' : (it[3] === 'ext' ? it[0] : '/' + (it[0] === 'index' ? '' : it[0]))) + '"' +
          (it[3] === 'request' ? ' data-hvb-request class="hvb-request-link"' : (it[3] === 'ext' ? ' target="_blank" rel="noopener" style="color:#25D366;"' : (it[0] === here() ? ' class="active"' : ''))) + '>' +
          '<i>' + it[1] + '</i>' + it[2] + '</a>';
      });
    });

    drawer.innerHTML =
      '<div class="hvb-drawer-top"><b>HVB মেনু</b>' +
      '<button class="hvb-x" type="button" aria-label="বন্ধ করুন">✕</button></div>' +
      '<div class="hvb-userblock" id="hvbUserBlock"></div>' +
      '<div class="hvb-nav">' + nav + '</div>' +
      '<div class="hvb-drawer-foot" id="hvbDrawerFoot">' +
      '<small>© ২০২৬ HVB — Hyper Vision Bangla</small></div>';

    drawer.querySelector('.hvb-x').addEventListener('click', closeDrawer);
    document.body.appendChild(scrim);
    document.body.appendChild(drawer);

    // Floating WA button removed to prevent mobile overlap clutter
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeDrawer();
    });
  }

  function buildRequestModal() {
    var overlay = document.createElement('div');
    overlay.className = 'hvb-request-overlay'; overlay.id = 'hvbRequestOverlay';
    overlay.innerHTML = '<div class="hvb-request-box" role="dialog" aria-modal="true" aria-labelledby="hvbRequestTitle">' +
      '<div class="hvb-request-head"><div><h2 id="hvbRequestTitle">Request a Course</h2><p>আপনি যে ধরনের AI ভিডিও বানানো শিখতে চান, আমাদের জানান।</p></div><button class="hvb-x" type="button" data-hvb-request-close aria-label="বন্ধ করুন">✕</button></div>' +
      '<form class="hvb-request-form" id="hvbRequestForm"><input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">' +
      '<label for="hvbReqName">আপনার নাম *</label><input id="hvbReqName" name="name" maxlength="80" required placeholder="আপনার নাম">' +
      '<label for="hvbReqContact">মোবাইল নাম্বার বা ইমেইল *</label><input id="hvbReqContact" name="contact" maxlength="120" required placeholder="01XXXXXXXXX অথবা email@example.com">' +
      '<label for="hvbReqTopic">কোন ধরনের AI ভিডিও শিখতে চান? *</label><input id="hvbReqTopic" name="topic" maxlength="180" required placeholder="যেমন: AI ইসলামিক গল্পের ভিডিও">' +
      '<label for="hvbReqDetails">আরও কিছু জানাতে চান? (ঐচ্ছিক)</label><textarea id="hvbReqDetails" name="details" maxlength="800" placeholder="কী কী শিখতে চান সংক্ষেপে লিখুন"></textarea>' +
      '<div class="hvb-request-actions"><span class="hvb-request-state" id="hvbRequestState"></span><button type="button" class="hvb-btn-quiet" data-hvb-request-close>Cancel</button><button type="submit" class="hvb-btn-accent hvb-request-submit">Send Request</button></div></form></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function(e){ if(e.target===overlay || e.target.closest('[data-hvb-request-close]')) closeRequest(); });
    overlay.querySelector('form').addEventListener('submit', submitRequest);
  }
  function openRequest() { closeDrawer(); var o=document.getElementById('hvbRequestOverlay'); if(o){o.classList.add('open');document.body.style.overflow='hidden';setTimeout(function(){document.getElementById('hvbReqName').focus()},50)} }
  function closeRequest() { var o=document.getElementById('hvbRequestOverlay'); if(o)o.classList.remove('open');document.body.style.overflow=''; }
  async function submitRequest(e) {
    e.preventDefault(); var f=e.currentTarget, st=document.getElementById('hvbRequestState'), btn=f.querySelector('.hvb-request-submit');
    var data={event:'course_request',name:f.name.value.trim(),contact:f.contact.value.trim(),topic:f.topic.value.trim(),details:f.details.value.trim(),website:f.website.value,page:location.pathname,visitor_id:localStorage.getItem('hvb_vid')||'course-request',referrer:document.referrer||''};
    if(data.name.length<2||data.contact.length<5||data.topic.length<5){st.textContent='নাম, যোগাযোগের তথ্য ও কোর্সের বিষয় লিখুন।';return}
    btn.disabled=true;btn.innerHTML='<span class="hvb-request-spin"></span>';st.textContent='';
    try{var r=await fetch('/api/track',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});var d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||'অনুরোধ পাঠানো যায়নি');f.reset();st.textContent='অনুরোধটি পাঠানো হয়েছে। ধন্যবাদ!';setTimeout(closeRequest,1400)}catch(err){st.textContent=err.message||'অনুরোধ পাঠানো যায়নি। আবার চেষ্টা করুন।'}finally{btn.disabled=false;btn.textContent='Send Request'}
  }
  window.openCourseRequest = openRequest;
  document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('[data-hvb-request]');if(a){e.preventDefault();openRequest()}});

  function openDrawer() {
    scrim.classList.add('open');
    drawer.classList.add('open');
  }
  function closeDrawer() {
    scrim.classList.remove('open');
    drawer.classList.remove('open');
  }

  function buildHeaderActions() {
    var header = document.querySelector('header');
    if (!header) return;

    var isModern = header.classList.contains('glass-nav');

    // On modern pages, intercept existing "শুরু করুন" button so clicking it opens login if logged out
    if (isModern) {
      header.querySelectorAll('button, a').forEach(function (el) {
        var t = (el.textContent || '').trim();
        if (t === 'শুরু করুন') {
          el.addEventListener('click', function (ev) {
            if (!HVB.user) {
              ev.preventDefault();
              ev.stopImmediatePropagation();
              go('/login?mode=signup');
            }
          }, true);
        }
      });
    }

    actions = document.createElement('div');
    actions.className = 'hvb-acc-actions';
    actions.innerHTML =
      '<button class="hvb-acc-login" type="button" id="hvbTopLogin" style="display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:10px;font-size:.82rem;font-weight:700;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.16);color:#F1F5F9;cursor:pointer;white-space:nowrap;">Sign In</button>' +
      (isModern ? '' :
        '<button class="hvb-btn-accent hvb-cta" type="button" id="hvbTopCta">শুরু করুন</button>' +
        '<button class="hvb-menu-btn" type="button" id="hvbMenuBtn" aria-label="মেনু">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
        'stroke-width="1.9" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>');

    if (isModern) {
      var rightBox = header.querySelector('.max-w-7xl > div:last-child');
      if (rightBox) {
        rightBox.insertBefore(actions, rightBox.firstChild);
      } else {
        var inner = header.querySelector('.max-w-7xl');
        (inner || header).appendChild(actions);
      }
    } else {
      var old = header.querySelector('.dots-wrap');
      if (old) old.remove();
      header.querySelectorAll('.btn-primary, .btn-ghost, a[href="/login"]').forEach(function (el) { el.remove(); });
      var nav = header.querySelector('nav');
      var links = nav && nav.querySelector('.links');
      if (links && !links.querySelector('[data-hvb-request]')) {
        var req = document.createElement('a'); req.href = '/#request-course'; req.setAttribute('data-hvb-request', ''); req.textContent = 'Request a Course'; links.appendChild(req);
      }
      (nav || header).appendChild(actions);
    }

    var loginBtn = actions.querySelector('#hvbTopLogin');
    if (loginBtn) {
      loginBtn.addEventListener('click', function () {
        if (HVB.user) openDrawer();
        else go('/login');
      });
    }
    var menuBtn = actions.querySelector('#hvbMenuBtn');
    if (menuBtn) menuBtn.addEventListener('click', openDrawer);
    var ctaBtn = actions.querySelector('#hvbTopCta');
    if (ctaBtn) {
      ctaBtn.addEventListener('click', function () {
        if (HVB.user) location.href = '/my-courses';
        else go('/login?mode=signup');
      });
    }
  }

  function go(base) {
    if (HVB.overlay) HVB.overlay(true);
    location.href = base + (base.indexOf('?') > -1 ? '&' : '?') + 'next=' + nextParam();
  }

  /* ---------------- রেন্ডার ---------------- */
  function render() {
    var u = HVB.user;
    var block = document.getElementById('hvbUserBlock');
    var foot = document.getElementById('hvbDrawerFoot');
    if (!block) return;

    if (u) {
      var email = u.email || '';
      var name = (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || email.split('@')[0];
      var pic = (u.user_metadata && (u.user_metadata.avatar_url || u.user_metadata.picture)) || '';
      block.innerHTML =
        '<div class="hvb-userrow"><div class="av">' +
        (pic ? '<img src="' + esc(pic) + '" alt="">' : esc((name || 'H').charAt(0).toUpperCase())) +
        '</div><div class="who"><b>' + esc(name) + '</b><span>' + esc(email) + '</span></div></div>';

      foot.innerHTML =
        '<button class="hvb-signout" type="button" id="hvbSignOut">সাইন আউট</button>' +
        '<small>© ২০২৬ HVB — Hyper Vision Bangla</small>';
      foot.querySelector('#hvbSignOut').addEventListener('click', signOut);

      if (actions) {
        var cta = actions.querySelector('#hvbTopCta');
        if (cta) cta.textContent = 'আমার কোর্স';
        var lbtn = actions.querySelector('#hvbTopLogin');
        if (lbtn) { lbtn.classList.add('hvb-hidden'); lbtn.style.setProperty('display', 'none', 'important'); }
        if (!actions.querySelector('.hvb-avatar')) {
          var av = document.createElement('button');
          av.type = 'button';
          av.className = 'hvb-avatar';
          av.title = email;
          av.setAttribute('aria-label', 'প্রোফাইল');
          av.innerHTML = pic ? '<img src="' + esc(pic) + '" alt="">' : esc((name || 'H').charAt(0).toUpperCase());
          av.addEventListener('click', openDrawer);
          actions.insertBefore(av, actions.firstChild);
        }
      }
    } else {
      block.innerHTML =
        '<div class="hvb-guest"><b>স্বাগতম</b>' +
        '<p>লগইন করলে আপনার কেনা কোর্স যেকোনো ডিভাইস থেকে নিজেই খুলে যাবে।</p>' +
        '<div class="row"><button class="hvb-btn-accent" type="button" id="hvbDrawerLogin">লগইন</button>' +
        '<button class="hvb-btn-quiet" type="button" id="hvbDrawerSignup">সাইন আপ</button></div></div>';
      block.querySelector('#hvbDrawerLogin').addEventListener('click', function () { go('/login'); });
      block.querySelector('#hvbDrawerSignup').addEventListener('click', function () { go('/login?mode=signup'); });
      foot.innerHTML = '<small>© ২০২৬ HVB — Hyper Vision Bangla</small>';
      if (actions) {
        var a = actions.querySelector('.hvb-avatar');
        if (a) a.remove();
        var cta2 = actions.querySelector('#hvbTopCta');
        if (cta2) cta2.textContent = 'শুরু করুন';
      }
    }
  }

  /* ---------------- Supabase ---------------- */
  function loadScript(src) {
    return new Promise(function (res, rej) {
      if (window.supabase) return res();
      var s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = rej;
      document.head.appendChild(s);
    });
  }

  HVB.init = async function () {
    HVB._initError = '';
    try {
      var resp = await fetch(CFG_URL, { cache: 'no-store' });
      if (!resp.ok) throw new Error('API Error (' + resp.status + ')');
      var cfg = await resp.json();
      if (!cfg || !cfg.enabled || !cfg.url || !cfg.anonKey) {
        throw new Error('Supabase Auth কনফিগার করা নেই (SUPABASE_URL / SUPABASE_ANON_KEY চেক করুন)');
      }
      if (!window.supabase || !window.supabase.createClient) {
        try {
          await loadScript(SB_CDN);
        } catch (e1) {
          await loadScript('https://unpkg.com/@supabase/supabase-js@2/dist/umd/supabase.js');
        }
      }
      if (!window.supabase || !window.supabase.createClient) {
        throw new Error('Supabase SDK লোড হয়নি (ইন্টারনেট বা AdBlocker চেক করুন)');
      }
      HVB.sb = window.supabase.createClient(cfg.url, cfg.anonKey);
      var got = await HVB.sb.auth.getSession();
      HVB.session = (got.data && got.data.session) || null;
      HVB.user = HVB.session ? HVB.session.user : null;
      HVB.sb.auth.onAuthStateChange(function (_e, s) {
        HVB.session = s || null;
        HVB.user = s ? s.user : null;
        render();
      });
    } catch (e) {
      HVB.sb = null;
      HVB._initError = (e && e.message) ? e.message : 'অজানা এরর';
    }
    HVB.ready = true;
    render();
    HVB._waiters.splice(0).forEach(function (fn) { fn(); });
  };

  HVB.whenReady = function (fn) {
    HVB.ready ? fn() : HVB._waiters.push(fn);
  };

  HVB.signInWithGoogle = async function (nextUrl) {
    try {
      if (!HVB.sb) await HVB.init();
      if (!HVB.sb) {
        return { ok: false, error: HVB._initError ? ('সমস্যা: ' + HVB._initError) : 'লগইন সার্ভিস এখন চালু করা যায়নি। একটু পরে আবার চেষ্টা করুন।' };
      }
      var cleanNext = String(nextUrl || 'my-courses').replace(/^\/+/, '').replace(/\.html$/i, '');
      var redirectUrl = location.origin + '/' + cleanNext;
      var res = await HVB.sb.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          queryParams: { prompt: 'select_account' }
        }
      });
      if (res && res.error) {
        return { ok: false, error: res.error.message || 'Google লগইন শুরু করা যায়নি।' };
      }
      if (res && res.data && res.data.url) {
        location.href = res.data.url;
        return { ok: true };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err && err.message) || 'Google লগইন করতে সমস্যা হয়েছে।' };
    }
  };

  function signOut() {
    (async function () {
      if (HVB.sb) await HVB.sb.auth.signOut();
      HVB.session = null;
      HVB.user = null;
      render();
      closeDrawer();
      var p = here();
      if (p === 'my-courses' || p === 'affiliate-dashboard' || p === 'admin') location.href = '/';
    })();
  }
  HVB.signOut = signOut;

  /* ---------------- লগইন গেট ---------------- */
  HVB.gate = function (fn) {
    HVB.whenReady(function () {
      if (!HVB.sb || HVB.user) return fn(); // লগইন বন্ধ থাকলে পুরোনো ফ্লো ঠিক থাকবে
      go('/login');
    });
  };
  window.hvbGate = HVB.gate;

  /* data-hvb-gate থাকা লিংক/বাটনে অটো গেট */
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-hvb-gate]');
    if (!el) return;
    if (!HVB.ready) { e.preventDefault(); HVB.gate(function () { el.click(); }); return; }
    if (HVB.sb && !HVB.user) {
      e.preventDefault();
      e.stopPropagation();
      go('/login');
    }
  }, true);

  /* ---------------- মাইক্রো-ইন্টারঅ্যাকশন + লোডিং ---------------- */
  function mountUiLayer() {
    if (!document.getElementById('hvbProgress')) {
      var bar = document.createElement('div');
      bar.id = 'hvbProgress';
      document.body.appendChild(bar);
      var loader = document.createElement('div');
      loader.id = 'hvbLoader';
      loader.innerHTML =
        '<div class="hvb-spinwrap"><span class="hvb-ring2"></span><div class="hvb-spin"></div></div>';
      document.body.appendChild(loader);
    }
    var bar = document.getElementById('hvbProgress');
    var pending = 0, width = 0, timer = null;

    function start() {
      pending++;
      if (pending > 1) return;
      width = 8; bar.classList.add('on'); bar.style.width = '8%';
      timer = setInterval(function () {
        width = Math.min(92, width + (92 - width) * 0.12 + 1);
        bar.style.width = width.toFixed(1) + '%';
      }, 220);
    }
    function done() {
      pending = Math.max(0, pending - 1);
      if (pending) return;
      clearInterval(timer);
      bar.style.width = '100%';
      setTimeout(function () { bar.classList.remove('on'); bar.style.width = '0'; }, 320);
    }
    HVB.loadStart = start;
    HVB.loadDone = done;
    HVB.overlay = function (on) {
      var el = document.getElementById('hvbLoader');
      if (el) el.classList.remove('on');
    };

    var origFetch = window.fetch;
    if (origFetch && !origFetch.__hvb) {
      var wrapped = function (input, init) {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        var track = url.indexOf('/api/') > -1;
        if (track) start();
        var pr = origFetch.apply(this, arguments);
        return track ? pr.then(function (r) { done(); return r; }, function (e) { done(); throw e; }) : pr;
      };
      wrapped.__hvb = true;
      window.fetch = wrapped;
    }

    /* ক্লিকে ripple */
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.hvb-btn-accent, .hvb-btn-quiet, .btn-primary, .buy-btn');
      if (!b) return;
      var rect = b.getBoundingClientRect();
      var size = Math.max(rect.width, rect.height);
      var sp = document.createElement('span');
      sp.className = 'hvb-ripple';
      sp.style.width = sp.style.height = size + 'px';
      sp.style.left = (e.clientX - rect.left - size / 2) + 'px';
      sp.style.top = (e.clientY - rect.top - size / 2) + 'px';
      if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
      b.style.overflow = 'hidden';
      b.appendChild(sp);
      setTimeout(function () { sp.remove(); }, 620);
    });

    /* ইন্টারনাল লিংক/নেভিগেশনে স্পিনার */
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      if (a.target === '_blank' || a.hasAttribute('download')) return;
      var href = a.getAttribute('href') || '';
      if (!href || href[0] === '#' || /^(mailto:|tel:|javascript:)/i.test(href)) return;
      var u;
      try { u = new URL(a.href, location.href); } catch (_) { return; }
      if (u.origin !== location.origin) return;
      if (u.pathname === location.pathname && u.hash) return;
      start();
      HVB.overlay(true);
    });
    window.addEventListener('pageshow', function () { HVB.overlay(false); done(); });
    window.addEventListener('beforeunload', function () { HVB.overlay(true); });

    /* স্ক্রল রিভিল */
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
      }, { threshold: 0.12 });
      document.querySelectorAll('.hvb-reveal').forEach(function (el) { io.observe(el); });
    }
  }

  function boot() {
    mountUiLayer();
    buildDrawer();
    buildRequestModal();
    buildHeaderActions();
    render();
    HVB.init();
  }
  document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', boot)
    : boot();
})();

/* === HVB GLOBAL LIVE THEME, ANNOUNCEMENT, POPUP & PER-COURSE INCOME SYNC (ZERO FLICKER) === */
(function () {
  if (/^\/admin/i.test(location.pathname)) return;
  var CACHE_KEY = 'hvb_live_cms_cache';
  function driveImg(u) {
    u = String(u || '').trim();
    var m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=|thumbnail\?id=)([-\w]{20,})/);
    return m ? ('https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1000') : u;
  }

  function applyGlobalCms(cms, isLive) {
    if (!cms) return;
    // 1) Custom Logo
    if (cms.customLogoDataUrl) {
      document.querySelectorAll('header img[src*="hvb-logo"], .hvb-custom-logo-img').forEach(function (img) {
        if (img.src !== cms.customLogoDataUrl) img.src = cms.customLogoDataUrl;
        img.style.display = 'block';
      });
    }
    // 2) Live Theme Preset (Dark or Light)
    if (cms.theme && cms.theme.primary) {
      var t = cms.theme;
      var root = document.documentElement;
      root.style.setProperty('--accent-cyan', t.primary);
      root.style.setProperty('--cyan', t.primary);
      if (t.secondary) { root.style.setProperty('--accent-violet', t.secondary); root.style.setProperty('--violet', t.secondary); }
      if (t.bg) { root.style.setProperty('--bg-obsidian', t.bg); root.style.setProperty('--bg', t.bg); document.body.style.backgroundColor = t.bg; }
      var st = document.getElementById('hvb-live-theme-css') || document.createElement('style');
      st.id = 'hvb-live-theme-css';
      if (t.mode === 'light') {
        st.textContent =
          'body{background:' + (t.bg || '#F8FAFC') + ' !important;color:#0F172A !important;}' +
          '.ambient-canvas{opacity:0.18 !important;}' +
          'header,header.glass-nav{background:rgba(255,255,255,0.92) !important;border-bottom:1px solid rgba(15,23,42,0.10) !important;}' +
          'header a,header .font-display,header nav a{color:#0F172A !important;}' +
          '.lux-card,.card{background:#FFFFFF !important;border:1px solid rgba(15,23,42,0.10) !important;color:#0F172A !important;box-shadow:0 12px 30px -15px rgba(15,23,42,0.15) !important;}' +
          'h1,h2,h3,h4,.text-white{color:#0F172A !important;}' +
          '.text-slate-300,.text-slate-400,.text-slate-200{color:#475569 !important;}' +
          '.btn-primary{background:linear-gradient(135deg,' + t.primary + ',' + (t.secondary || t.primary) + ') !important;color:#FFFFFF !important;}' +
          '.btn-secondary{background:#F1F5F9 !important;color:#0F172A !important;border-color:#CBD5E1 !important;}' +
          'footer{background:#F1F5F9 !important;border-top:1px solid #E2E8F0 !important;color:#334155 !important;}';
      } else {
        st.textContent = '.btn-primary{background:linear-gradient(135deg,' + t.primary + ',' + (t.secondary || '#7C3AED') + ') !important;}';
      }
      if (!st.parentNode) document.head.appendChild(st);
    }
    // 3) Announcement Bar (supports live update AND live removal when disabled in Admin)
    var existingAnn = document.getElementById('hvb-live-ann');
    if (cms.announcement && cms.announcement.active && cms.announcement.text) {
      var bar = existingAnn || document.createElement('div');
      bar.id = 'hvb-live-ann';
      bar.style.cssText = 'background:linear-gradient(90deg,' + ((cms.theme && cms.theme.primary) || '#06B6D4') + ',' + ((cms.theme && cms.theme.secondary) || '#7C3AED') + ');color:#040711;font-weight:700;font-size:12.5px;text-align:center;padding:8px 14px;position:relative;z-index:45;';
      if (cms.announcement.link && /^(\/|https?:\/\/)/i.test(cms.announcement.link)) {
        bar.innerHTML = '<a href="' + cms.announcement.link.replace(/"/g, '') + '" style="color:inherit;text-decoration:none;">' + cms.announcement.text.replace(/</g, '&lt;') + ' →</a>';
      } else { bar.textContent = cms.announcement.text; }
      if (!existingAnn) document.body.insertBefore(bar, document.body.firstChild);
    } else if (existingAnn) {
      existingAnn.remove();
    }
    // 4) Promo Popup (only trigger on live fetch)
    if (isLive && cms.popup && cms.popup.active && cms.popup.title && !sessionStorage.getItem('hvb_popup_seen')) {
      setTimeout(function () {
        if (sessionStorage.getItem('hvb_popup_seen')) return;
        sessionStorage.setItem('hvb_popup_seen', '1');
        var ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(4,7,17,0.82);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;';
        ov.innerHTML =
          '<div style="max-width:420px;width:100%;background:#0F172A;border:1px solid rgba(34,211,238,0.35);border-radius:22px;padding:24px;text-align:center;color:#F8FAFC;position:relative;">' +
            '<button type="button" id="hvbPopClose" style="position:absolute;top:12px;right:14px;background:rgba(255,255,255,0.08);border:0;color:#cbd5e1;width:30px;height:30px;border-radius:99px;cursor:pointer;">✕</button>' +
            '<div style="display:inline-block;padding:4px 12px;border-radius:99px;background:rgba(34,211,238,0.15);color:#22D3EE;font-size:11px;font-weight:700;margin-bottom:10px;">বিশেষ অফার 🎁</div>' +
            '<h3 style="font-size:20px;font-weight:800;margin:0 0 8px;">' + String(cms.popup.title).replace(/</g, '&lt;') + '</h3>' +
            '<p style="font-size:13px;color:#94A3B8;margin:0 0 16px;">' + String(cms.popup.body || '').replace(/</g, '&lt;') + '</p>' +
            (cms.popup.coupon ? '<div style="padding:10px;border-radius:12px;background:#05070E;border:1px dashed #22D3EE;font-family:monospace;font-size:15px;font-weight:800;color:#22D3EE;margin-bottom:16px;">কুপন কোড: ' + String(cms.popup.coupon).replace(/</g, '&lt;') + '</div>' : '') +
            '<a href="' + String(cms.popup.link || '/courses').replace(/"/g, '') + '" style="display:block;padding:12px;border-radius:12px;background:linear-gradient(135deg,#06B6D4,#3B82F6);color:#fff;font-weight:700;text-decoration:none;font-size:14px;">অফারটি নিন →</a>' +
          '</div>';
        document.body.appendChild(ov);
        ov.addEventListener('click', function (e) { if (e.target === ov || e.target.id === 'hvbPopClose') ov.remove(); });
      }, 3500);
    }
    // 5) Per-Course Page Live Sync (Title, Thumbnail, Price, FB Income toggle, Affiliate Income)
    var pathMap = {
      '/course-bundle': 'bundle', '/course-short': 'short', '/course-long': 'long',
      '/ai-kids-comedy': 'kids', '/course-2d-animation': '2d-animation', '/course-snake-comedy': 'snake-comedy'
    };
    var cleanPath = location.pathname.replace(/\.html$/i, '');
    var cid = pathMap[cleanPath];
    if (cid && Array.isArray(cms.courses)) {
      var course = cms.courses.find(function (x) { return x.id === cid || x.slug === cid || ('/' + x.slug) === cleanPath; });
      if (course) {
        var h1 = document.querySelector('main h1');
        if (h1 && (course.bnTitle || course.title)) h1.textContent = course.bnTitle || course.title;
        if (course.customBannerDataUrl || course.repoBanner) {
          var newImg = driveImg(course.customBannerDataUrl || course.repoBanner);
          document.querySelectorAll('img[data-course-img]').forEach(function (im) {
            if (im.src !== newImg) im.src = newImg;
            im.style.opacity = '1';
          });
        }
        document.querySelectorAll('section[id*="monetization"]').forEach(function (sec) {
          sec.style.display = (course.showFbIncome === false) ? 'none' : '';
        });
        var box = document.getElementById('hvb-live-course-income');
        if (!box && (course.avgIncome || course.showAffiliateIncome !== false || course.showFbIncome !== false)) {
          box = document.createElement('div');
          box.id = 'hvb-live-course-income';
          box.style.cssText = 'margin:18px 0;padding:16px 18px;border-radius:16px;background:linear-gradient(135deg,rgba(16,185,129,0.10),rgba(6,182,212,0.08));border:1px solid rgba(52,211,153,0.3);';
          var target = document.querySelector('main h1');
          if (target && target.parentNode) target.parentNode.insertBefore(box, target.nextSibling);
        }
        if (box) {
          var parts = [];
          if (course.avgIncome) parts.push('<div style="font-size:15px;font-weight:800;color:#34D399;margin-bottom:6px;">💰 গড় সম্ভাব্য আয়: ' + String(course.avgIncome).replace(/</g, '&lt;') + '</div>');
          var badges = [];
          if (course.showFbIncome !== false) badges.push('<span style="display:inline-block;padding:4px 10px;border-radius:8px;background:rgba(6,182,212,0.15);color:#67E8F9;font-size:11px;font-weight:700;">📱 Facebook মনিটাইজেশন প্রযোজ্য</span>');
          else badges.push('<span style="display:inline-block;padding:4px 10px;border-radius:8px;background:rgba(148,163,184,0.15);color:#CBD5E1;font-size:11px;font-weight:700;">📱 এই কোর্সে Facebook আয় নয় — সরাসরি স্কিল/অ্যাফিলিয়েট আয়</span>');
          if (course.showAffiliateIncome !== false) badges.push('<span style="display:inline-block;padding:4px 10px;border-radius:8px;background:rgba(16,185,129,0.18);color:#6EE7B7;font-size:11px;font-weight:700;">⚡ Affiliate কমিশন ' + (course.affiliatePct || 20) + '% (প্রথম দিন থেকেই আয়)</span>');
          parts.push('<div style="display:flex;flex-wrap:wrap;gap:8px;">' + badges.join('') + '</div>');
          box.innerHTML = parts.join('');
        }
      }
    }
  }

  // Step A: Apply cached CMS IMMEDIATELY (0ms delay -> ZERO flicker on refresh!)
  try {
    var cached = localStorage.getItem(CACHE_KEY);
    if (cached) applyGlobalCms(JSON.parse(cached), false);
  } catch (e) {}

  // Step B: Fetch fresh live CMS in background and update cache
  fetch('/api/admin?public=cms&_t=' + Date.now(), { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (d && d.cms) {
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(d.cms)); } catch (e) {}
        applyGlobalCms(d.cms, true);
      }
    }).catch(function () {});
})();

/* === HVB CHECKOUT PENDING SPINNER UI LAYER (Batch 7 — 2026-12-14) === */
(function () {
  'use strict';
  if (window.__hvbCheckoutPendingInit) return;
  window.__hvbCheckoutPendingInit = true;
  var PENDING_TEXT = 'অপেক্ষা করুন, পেমেন্ট পেজ লোড হচ্ছে… (৩-৪ সেকেন্ড)';
  var SPINNER_HTML = '<span class="hvb-btn-spinner" aria-hidden="true"></span>';
  var STATUS_HTML = '<div class="hvb-pending-status-banner" role="status" aria-live="polite">' + SPINNER_HTML + '<span>' + PENDING_TEXT + '</span></div>';
  function injectCss() {
    if (document.getElementById('hvb-checkout-pending-css')) return;
    var s = document.createElement('style');
    s.id = 'hvb-checkout-pending-css';
    s.textContent = '@keyframes hvbBtnSpin{to{transform:rotate(360deg)}}' +
      '.hvb-btn-spinner{display:inline-block;width:16px;height:16px;min-width:16px;border:2px solid rgba(255,255,255,.35);border-top-color:#fff;border-radius:50%;animation:hvbBtnSpin .7s linear infinite;vertical-align:-3px;margin-right:8px}' +
      '.hvb-btn-pending{cursor:wait!important;opacity:.92}' +
      '.hvb-pending-status-banner{display:flex;align-items:center;justify-content:center;gap:2px;padding:12px 14px;border-radius:12px;background:rgba(6,182,212,.14);border:1px solid rgba(103,232,249,.45);color:#A5F3FC;font-size:14px;font-weight:700;line-height:1.5;text-align:center}';
    (document.head || document.documentElement).appendChild(s);
  }
  function findSubmitBtn(form) {
    return form.querySelector('#checkout-submit-btn') || form.querySelector('#cm-submit-btn') || form.querySelector('button[type="submit"]') || form.querySelector('input[type="submit"]');
  }
  function isFinalStatus(html) {
    if (!html) return false;
    if (html.indexOf('hvb-pending-status-banner') !== -1) return false;
    return /bg-emerald-|bg-rose-|bg-amber-|bg-red-|✅|⚠️|WhatsApp|TrxID|সমস্যা|ব্যর্থ|ভুল|error/i.test(html);
  }
  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    if (!form || form.id !== 'hvb-checkout-form') return;
    if (form.dataset.hvbPending === '1') { ev.preventDefault(); ev.stopPropagation(); return; }
    try { if (form.checkValidity && !form.checkValidity()) return; } catch (e) {}
    var btn = findSubmitBtn(form);
    if (!btn) return;
    injectCss();
    form.dataset.hvbPending = '1';
    var originalHtml = btn.innerHTML;
    var originalDisabled = btn.disabled;
    var restored = false;
    var observers = [];
    var banner = null;
    var statusBox = document.getElementById('checkout-status-box');
    var statusEl = document.getElementById('checkout-status');
    var cmError = document.getElementById('cm-error');
    var payLoader = document.getElementById('hvb-pay-loader');
    function restore() {
      if (restored) return;
      restored = true;
      observers.forEach(function (o) { try { o.disconnect(); } catch (e) {} });
      form.dataset.hvbPending = '';
      btn.innerHTML = originalHtml;
      btn.disabled = originalDisabled;
      btn.removeAttribute('aria-busy');
      btn.classList.remove('hvb-btn-pending');
      if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    }
    function syncStatus() {
      if (restored) return;
      if (statusBox) {
        if (isFinalStatus(statusBox.innerHTML)) { restore(); return; }
        statusBox.classList.remove('hidden');
        statusBox.style.display = 'block';
        if (statusBox.innerHTML.indexOf('hvb-pending-status-banner') === -1) statusBox.innerHTML = STATUS_HTML;
      } else if (statusEl) {
        statusEl.classList.remove('hidden');
        statusEl.innerHTML = STATUS_HTML;
      }
    }
    btn.innerHTML = SPINNER_HTML + '<span>' + PENDING_TEXT + '</span>';
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.classList.add('hvb-btn-pending');
    if (!statusBox && !statusEl && btn.parentNode) {
      banner = document.createElement('div');
      banner.id = 'hvb-checkout-pending-status';
      banner.style.marginBottom = '12px';
      banner.innerHTML = STATUS_HTML;
      btn.parentNode.insertBefore(banner, btn);
    }
    syncStatus();
    setTimeout(syncStatus, 0);
    setTimeout(syncStatus, 150);
    if (window.MutationObserver) {
      var btnObserver = new MutationObserver(function () {
        if (!btn.disabled && !restored) setTimeout(restore, 0);
      });
      btnObserver.observe(btn, { attributes: true, attributeFilter: ['disabled'] });
      observers.push(btnObserver);
      if (statusBox) {
        var statusObserver = new MutationObserver(function () {
          if (restored) return;
          if (isFinalStatus(statusBox.innerHTML)) restore();
          else if (statusBox.innerHTML.indexOf('hvb-pending-status-banner') === -1) syncStatus();
        });
        statusObserver.observe(statusBox, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
        observers.push(statusObserver);
      }
      if (cmError || payLoader) {
        var cmObserver = new MutationObserver(function () {
          if (restored) return;
          var errVisible = cmError && !cmError.classList.contains('hidden') && (cmError.textContent || '').trim().length > 0;
          if (errVisible) restore();
        });
        if (cmError) cmObserver.observe(cmError, { attributes: true, attributeFilter: ['class', 'style'], childList: true, subtree: true });
        if (payLoader) cmObserver.observe(payLoader, { attributes: true, attributeFilter: ['class', 'style'] });
        observers.push(cmObserver);
      }
      var modalId = document.getElementById('hvb-checkout-modal') ? 'hvb-checkout-modal' : (document.getElementById('checkout-modal') ? 'checkout-modal' : null);
      var modal = modalId ? document.getElementById(modalId) : null;
      if (modal) {
        var modalObserver = new MutationObserver(function () {
          if (modal.classList.contains('hidden')) restore();
        });
        modalObserver.observe(modal, { attributes: true, attributeFilter: ['class', 'style'] });
        observers.push(modalObserver);
      }
    }
    window.addEventListener('pageshow', restore, { once: true });
    setTimeout(restore, 30000);
  }, true);
})();

/* Batch8 pending overlay: full-screen large spinner on checkout submit (mobile+desktop, all checkout pages). Batch7 button spinner unchanged. No overlay on coupon apply or validation fail; hides on error/manual finish/modal close/pageshow/30s. */
(function(){
  if(window.__hvbCheckoutOverlayInit)return; window.__hvbCheckoutOverlayInit=true;
  var overlay=null,hideTimer=null,observer=null,shownAt=0;
  function ensure(){
    if(overlay)return overlay;
    var style=document.createElement('style');
    style.textContent='#hvb-pending-overlay{position:fixed;inset:0;z-index:100000;display:none;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:rgba(5,7,14,.72);backdrop-filter:blur(6px);text-align:center;padding:24px;}#hvb-pending-overlay.show{display:flex;}#hvb-pending-overlay .hvb-big-spinner{width:72px;height:72px;border-radius:50%;border:6px solid rgba(0,229,255,.18);border-top-color:#00E5FF;border-right-color:#7C3AED;animation:hvbOverlaySpin .75s linear infinite;}@keyframes hvbOverlaySpin{to{transform:rotate(360deg);}}#hvb-pending-overlay .hvb-pending-title{font-size:1.35rem;font-weight:800;color:#fff;line-height:1.4;}#hvb-pending-overlay .hvb-pending-sub{font-size:.95rem;color:#A5F3FC;}@media (prefers-reduced-motion:reduce){#hvb-pending-overlay .hvb-big-spinner{animation-duration:1.6s;}}';
    document.head.appendChild(style);
    overlay=document.createElement('div'); overlay.id='hvb-pending-overlay'; overlay.setAttribute('role','status'); overlay.setAttribute('aria-live','polite'); overlay.setAttribute('aria-busy','true');
    overlay.innerHTML='<div class="hvb-big-spinner" aria-hidden="true"></div><div class="hvb-pending-title">অপেক্ষা করুন, পেমেন্ট পেজ লোড হচ্ছে… (৩-৪ সেকেন্ড)</div><div class="hvb-pending-sub">পেজ বন্ধ করবেন না / আবার চাপ দেবেন না</div>';
    document.body.appendChild(overlay); return overlay;
  }
  function hide(){ if(overlay)overlay.classList.remove('show'); if(hideTimer){clearTimeout(hideTimer);hideTimer=null;} if(observer){observer.disconnect();observer=null;} }
  function show(form){
    ensure().classList.add('show'); shownAt=Date.now();
    if(hideTimer)clearTimeout(hideTimer); hideTimer=setTimeout(hide,30000);
    if(observer)observer.disconnect();
    observer=new MutationObserver(function(){
      var modal=form.closest('[id*=checkout]');
      if(modal&&modal.classList.contains('hidden')){hide();return;}
      var status=form.querySelector('#hvb-checkout-status,[id*=checkout-status],[role=status]');
      var txt=status?status.textContent||'':'';
      if(/ব্যর্থ|error|WhatsApp|ম্যানুয়াল|manual|আবার চেষ্টা/i.test(txt)){hide();return;}
      var btn=form.querySelector('#hvb-checkout-submit,#checkout-submit-btn,[data-checkout-submit],button[type=submit]');
      if(btn&&!btn.disabled&&btn.getAttribute('aria-busy')!=='true'&&Date.now()-shownAt>800){hide();}
    });
    observer.observe(document.body,{attributes:true,childList:true,subtree:true,characterData:true,attributeFilter:['class','disabled','aria-busy','hidden','style']});
  }
  document.addEventListener('submit',function(e){
    var form=e.target; if(!form||form.tagName!=='FORM')return;
    var isCheckout=/checkout/i.test(form.id||'')||!!form.querySelector('[data-checkout-submit],#hvb-checkout-submit,#checkout-submit-btn');
    if(!isCheckout)return;
    if(form.checkValidity&&!form.checkValidity())return;
    show(form);
  },true);
  window.addEventListener('pageshow',hide);
})();
