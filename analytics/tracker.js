/* Portfolio analytics tracker — sends visits, page views, engaged time,
   clicks, scroll depth, downloads and outbound links to Supabase. */
(function () {
  'use strict';
  var C = window.IK_ANALYTICS || {};
  if (!C.supabaseUrl || !C.supabaseAnonKey) return;
  var ls = safe(function () { return window.localStorage; });
  var ss = safe(function () { return window.sessionStorage; });
  if (navigator.webdriver) return;
  if (ls && ls.getItem('ik-an-ignore') === '1') return; // the owner's own browser
  if (navigator.doNotTrack === '1' || window.globalPrivacyControl) return;

  var ENDPOINT = C.supabaseUrl.replace(/\/$/, '') + '/rest/v1/events';
  var SESSION_IDLE = 30 * 60 * 1000;

  function safe(f) { try { return f(); } catch (e) { return null; } }
  function id() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  function cut(s, n) { s = s == null ? '' : String(s); return s.length > n ? s.slice(0, n) : s; }

  /* ---------- consent ---------- */
  function consent() { return ls ? ls.getItem('ik-an-consent') : null; }
  if (C.requireConsent && consent() === 'no') return;
  if (C.requireConsent && consent() !== 'yes') { showBanner(); return; }
  start();

  function showBanner() {
    var fr = (document.documentElement.lang || 'fr').indexOf('en') !== 0;
    var T = fr
      ? { msg: 'Ce site mesure son audience (pages vues, pays, appareil) pour améliorer le portfolio. Aucune donnée n\'est revendue.', yes: 'Accepter', no: 'Refuser' }
      : { msg: 'This site measures its audience (pages viewed, country, device) to improve the portfolio. No data is ever sold.', yes: 'Accept', no: 'Decline' };
    var css = document.createElement('style');
    css.textContent = '.ik-consent{position:fixed;left:16px;right:16px;bottom:16px;z-index:9999;max-width:560px;margin:0 auto;display:flex;gap:14px;align-items:center;flex-wrap:wrap;padding:14px 16px;border-radius:16px;background:var(--surface,#fff);color:var(--ink,#121314);border:1px solid var(--line,#dcdcd7);box-shadow:0 10px 40px rgba(0,0,0,.14);font:14px/1.45 var(--body,system-ui,sans-serif)}' +
      '.ik-consent p{flex:1 1 260px;margin:0}.ik-consent div{display:flex;gap:8px}' +
      '.ik-consent button{cursor:pointer;border-radius:999px;padding:9px 16px;font:600 13px var(--body,system-ui,sans-serif);border:1px solid var(--ink,#121314);background:var(--ink,#121314);color:var(--bg,#fff)}' +
      '.ik-consent button.ghost{background:transparent;color:var(--ink,#121314);border-color:var(--line,#dcdcd7)}';
    document.head.appendChild(css);
    var box = document.createElement('div');
    box.className = 'ik-consent'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', fr ? 'Mesure d\'audience' : 'Audience measurement');
    var p = document.createElement('p'); p.textContent = T.msg;
    var btns = document.createElement('div');
    var no = document.createElement('button'); no.type = 'button'; no.className = 'ghost'; no.textContent = T.no;
    var yes = document.createElement('button'); yes.type = 'button'; yes.textContent = T.yes;
    btns.append(no, yes); box.append(p, btns);
    var mount = function () { document.body.appendChild(box); };
    if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
    no.addEventListener('click', function () { if (ls) ls.setItem('ik-an-consent', 'no'); box.remove(); });
    yes.addEventListener('click', function () { if (ls) ls.setItem('ik-an-consent', 'yes'); box.remove(); start(); });
  }

  /* ---------- tracking ---------- */
  function start() {
    var visitor = ls && ls.getItem('ik-an-vid');
    if (!visitor) { visitor = id(); if (ls) ls.setItem('ik-an-vid', visitor); }

    var now = Date.now();
    var last = +(ss && ss.getItem('ik-an-last')) || 0;
    var session = ss && ss.getItem('ik-an-sid');
    var isNew = !session || now - last > SESSION_IDLE;
    if (isNew) { session = id(); if (ss) ss.setItem('ik-an-sid', session); }
    function touch() { if (ss) ss.setItem('ik-an-last', String(Date.now())); }
    touch();

    function page() { return cut(location.pathname + location.hash, 300); }

    var queue = [];
    function send(type, extra, ctx) {
      var row = { visitor_id: visitor, session_id: session, type: type, page: page(), title: cut(document.title, 300), data: extra || null };
      if (ctx) for (var k in ctx) row[k] = ctx[k];
      queue.push(row); touch();
      if (queue.length >= 10) flush(); else schedule();
    }
    var timer;
    function schedule() { clearTimeout(timer); timer = setTimeout(flush, 1500); }
    function flush() {
      clearTimeout(timer);
      if (!queue.length) return;
      var body = JSON.stringify(queue); queue = [];
      safe(function () {
        fetch(ENDPOINT, {
          method: 'POST', keepalive: body.length < 60000,
          headers: { 'Content-Type': 'application/json', apikey: C.supabaseAnonKey, Authorization: 'Bearer ' + C.supabaseAnonKey, Prefer: 'return=minimal' },
          body: body
        }).catch(function () {});
      });
    }

    /* device / browser / os */
    function device() {
      var ua = navigator.userAgent, uad = navigator.userAgentData;
      var os = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' :
        /Mac OS X|Macintosh/.test(ua) ? (navigator.maxTouchPoints > 1 ? 'iPadOS' : 'macOS') : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
      var br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' :
        /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Other';
      if (/FBAN|FBAV|Instagram|LinkedInApp/.test(ua)) br = /Instagram/.test(ua) ? 'Instagram app' : /LinkedInApp/.test(ua) ? 'LinkedIn app' : 'Facebook app';
      var tablet = /iPad|Tablet/.test(ua) || (os === 'iPadOS') || (/Android/.test(ua) && !/Mobile/.test(ua));
      var mobile = (uad && uad.mobile) || /Mobi|iPhone|iPod/.test(ua);
      return { device_type: tablet ? 'tablet' : mobile ? 'mobile' : 'desktop', os: os, browser: br,
        screen: screen.width + 'x' + screen.height };
    }

    function sessionStart(geo) {
      var q = new URLSearchParams(location.search), ref = document.referrer;
      if (ref && safe(function () { return new URL(ref).host === location.host; })) ref = '';
      var d = device();
      var ctx = {
        referrer: cut(ref, 500), utm_source: cut(q.get('utm_source'), 120) || null, utm_medium: cut(q.get('utm_medium'), 120) || null,
        utm_campaign: cut(q.get('utm_campaign'), 120) || null,
        timezone: cut(safe(function () { return Intl.DateTimeFormat().resolvedOptions().timeZone; }), 80),
        language: cut(navigator.language, 40), device_type: d.device_type, os: d.os, browser: d.browser, screen: d.screen
      };
      if (geo) { ctx.country = cut(geo.country, 80); ctx.country_code = cut(geo.country_code, 4); ctx.region = cut(geo.region, 120); ctx.city = cut(geo.city, 120); }
      send('session_start', { viewport: innerWidth + 'x' + innerHeight }, ctx);
    }

    if (isNew) {
      // Approximate location from the visitor's IP (the IP itself is never stored).
      var done = false;
      var fallback = setTimeout(function () { if (!done) { done = true; sessionStart(null); } }, 2500);
      fetch('https://get.geojs.io/v1/ip/geo.json').then(function (r) { return r.json(); }).then(function (g) {
        if (done) return; done = true; clearTimeout(fallback); sessionStart(g);
      }).catch(function () { if (!done) { done = true; clearTimeout(fallback); sessionStart(null); } });
    }

    /* page views (also for #case-study routes) + engaged time per page */
    var curPage = null, visibleSince = null, engaged = 0, maxScroll = 0, marks = {};
    function commitPage() {
      if (curPage == null) return;
      if (visibleSince) { engaged += Date.now() - visibleSince; visibleSince = document.visibilityState === 'visible' ? Date.now() : null; }
      if (engaged >= 1000) {
        var row = { visitor_id: visitor, session_id: session, type: 'engagement', page: curPage, title: cut(document.title, 300), data: { ms: Math.round(engaged), scroll: maxScroll } };
        queue.push(row);
      }
      engaged = 0;
    }
    function pageView() {
      var p = page();
      if (p === curPage) return;
      commitPage();
      curPage = p; maxScroll = 0; marks = {};
      visibleSince = document.visibilityState === 'visible' ? Date.now() : null;
      // title is updated by the site's router right after the hash changes
      setTimeout(function () { send('page_view', null); }, 50);
    }
    pageView();
    window.addEventListener('hashchange', pageView);
    window.addEventListener('popstate', pageView);

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { commitPage(); flush(); }
      else { visibleSince = Date.now(); touch(); }
    });
    window.addEventListener('pagehide', function () { commitPage(); flush(); });

    /* scroll depth */
    var st;
    window.addEventListener('scroll', function () {
      clearTimeout(st);
      st = setTimeout(function () {
        var h = document.documentElement.scrollHeight - innerHeight;
        var pct = h > 0 ? Math.min(100, Math.round(scrollY / h * 100)) : 100;
        if (pct > maxScroll) maxScroll = pct;
        [25, 50, 75, 90].forEach(function (m) { if (pct >= m && !marks[m]) { marks[m] = 1; send('scroll', { percent: m }); } });
      }, 200);
    }, { passive: true });

    /* clicks */
    function label(el) {
      var t = el.getAttribute('aria-label') || el.getAttribute('data-cap') || el.getAttribute('alt') || el.textContent || el.getAttribute('title') || '';
      t = t.replace(/\s+/g, ' ').trim();
      if (!t && el.querySelector) { var img = el.querySelector('img[alt]'); if (img) t = img.alt; }
      return cut(t, 120);
    }
    function selector(el) {
      var parts = [];
      for (var i = 0; el && el.nodeType === 1 && i < 4; i++, el = el.parentElement) {
        var s = el.tagName.toLowerCase();
        if (el.id) { parts.unshift(s + '#' + el.id); break; }
        var cls = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
        if (cls.length) s += '.' + cls.join('.');
        parts.unshift(s);
      }
      return cut(parts.join(' > '), 200);
    }
    document.addEventListener('click', function (e) {
      var el = e.target.closest && e.target.closest('a,button,[role=button],[data-lb],.card,input,select,summary,label,video,img');
      var target = el || e.target;
      var a = target.closest && target.closest('a[href]');
      var href = a ? a.getAttribute('href') : null;
      var info = {
        text: label(target), tag: target.tagName ? target.tagName.toLowerCase() : '', sel: selector(target),
        href: href ? cut(a.href, 300) : null,
        x: Math.round(e.pageX / document.documentElement.scrollWidth * 1000) / 10,
        y: Math.round(e.pageY), vw: innerWidth
      };
      send('click', info);
      if (a) {
        if (/^mailto:|^tel:/i.test(href)) send('contact', { href: cut(href.split('?')[0], 200), text: info.text });
        else if (/\.(pdf|zip|docx?|pptx?|xlsx?)(\?|#|$)/i.test(href)) send('download', { file: cut(href, 200), text: info.text });
        else if (a.host && a.host !== location.host) send('outbound', { url: cut(a.href, 300), text: info.text });
      }
    }, true);

    /* contact form */
    document.addEventListener('submit', function (e) {
      send('contact', { form: cut(e.target.id || 'form', 60) });
    }, true);

    /* video plays */
    document.addEventListener('play', function (e) {
      var v = e.target; if (!v || v.tagName !== 'VIDEO' || v.muted && v.autoplay) return;
      send('video_play', { src: cut(v.getAttribute('src') || v.currentSrc, 200), label: cut(v.getAttribute('aria-label'), 120) });
    }, true);

    /* keep engaged time current for long reads */
    setInterval(function () { if (document.visibilityState === 'visible') { commitPage(); flush(); } }, 60000);
  }
})();
