/* Admin dashboard — reads the events collected by analytics/tracker.js */
(function () {
  'use strict';
  var C = window.IK_ANALYTICS || {};
  var $ = function (id) { return document.getElementById(id); };
  var API = (C.supabaseUrl || '').replace(/\/$/, '');
  var KEY = C.supabaseAnonKey;
  var AUTH_KEY = 'ik-admin-auth';

  if (!API || !KEY) { $('setup').hidden = false; return; }

  /* ---------------- helpers ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtN(n) { return Math.round(n).toLocaleString('en-US'); }
  function fmtDur(ms) {
    var s = Math.round((ms || 0) / 1000);
    if (s < 60) return s + 's';
    var m = Math.floor(s / 60); s = s % 60;
    if (m < 60) return m + 'm ' + (s < 10 ? '0' : '') + s + 's';
    return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  }
  function fmtPct(x) { return isFinite(x) ? (Math.round(x * 1000) / 10) + '%' : '—'; }
  function fmtDate(d, withYear) {
    return new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: withYear ? 'numeric' : undefined, hour: '2-digit', minute: '2-digit' });
  }
  function fmtTime(d) { return new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
  function ago(d) {
    var s = Math.round((Date.now() - new Date(d)) / 1000);
    if (s < 60) return s + 's ago';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    return Math.floor(s / 86400) + ' d ago';
  }
  function flag(cc) {
    if (!cc || !/^[A-Za-z]{2}$/.test(cc)) return '';
    return String.fromCodePoint.apply(null, cc.toUpperCase().split('').map(function (c) { return 127397 + c.charCodeAt(0); })) + ' ';
  }
  function pageLabel(p) {
    if (!p) return '—';
    var hash = p.indexOf('#') >= 0 ? p.slice(p.indexOf('#')) : '';
    var path = (hash ? p.slice(0, p.indexOf('#')) : p).replace(/^.*\//, '/').replace(/\/index\.html$/, '/');
    if (path === '') path = '/';
    if (hash === '#' || hash === '#top') hash = '';
    return path + hash;
  }
  function host(url) { try { return new URL(url).host.replace(/^www\./, ''); } catch (e) { return url || ''; } }
  function inc(map, k, by) { map[k] = (map[k] || 0) + (by == null ? 1 : by); }
  function status(msg, err) { var s = $('status'); s.textContent = msg || ''; s.className = 'status' + (err ? ' err' : ''); }

  /* ---------------- auth ---------------- */
  var auth = null;
  try { auth = JSON.parse(localStorage.getItem(AUTH_KEY)); } catch (e) {}

  function saveAuth(a) {
    auth = a ? { access_token: a.access_token, refresh_token: a.refresh_token, expires_at: Date.now() + (a.expires_in || 3600) * 1000, email: a.user && a.user.email, last: a.user && a.user.last_sign_in_at } : null;
    if (auth) localStorage.setItem(AUTH_KEY, JSON.stringify(auth)); else localStorage.removeItem(AUTH_KEY);
  }
  function authReq(path, body) {
    return fetch(API + '/auth/v1/' + path, {
      method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error_description || j.msg || j.message || 'Sign-in failed'); return j; }); });
  }
  function token() {
    if (!auth) return Promise.reject(new Error('signed out'));
    if (auth.expires_at - 60000 > Date.now()) return Promise.resolve(auth.access_token);
    return authReq('token?grant_type=refresh_token', { refresh_token: auth.refresh_token })
      .then(function (a) { saveAuth(a); return auth.access_token; })
      .catch(function (e) { saveAuth(null); showLogin('Your session expired. Please sign in again.'); throw e; });
  }
  function rest(path, opts) {
    opts = opts || {};
    return token().then(function (t) {
      var headers = { apikey: KEY, Authorization: 'Bearer ' + t };
      if (opts.headers) for (var k in opts.headers) headers[k] = opts.headers[k];
      return fetch(API + path, { method: opts.method || 'GET', headers: headers, body: opts.body });
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error('Request failed (' + r.status + '): ' + t.slice(0, 160)); });
      return r.status === 204 ? null : r.json();
    });
  }

  function showLogin(msg) {
    $('app').hidden = true; $('login').hidden = false;
    $('login-msg').textContent = msg || '';
    $('sess-dlg').open && $('sess-dlg').close(); $('profile-dlg').open && $('profile-dlg').close();
  }
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, b = f.querySelector('button');
    b.disabled = true; $('login-msg').textContent = '';
    authReq('token?grant_type=password', { email: f.email.value.trim(), password: f.password.value })
      .then(function (a) { saveAuth(a); f.password.value = ''; return enter(); })
      .catch(function (err) { $('login-msg').textContent = err.message; })
      .then(function () { b.disabled = false; });
  });

  function enter() {
    return rest('/rest/v1/admins?select=user_id').then(function (rows) {
      if (!rows || !rows.length) { saveAuth(null); showLogin('This account is not an admin. Add it to the admins table (see analytics/README.md).'); return; }
      $('login').hidden = true; $('app').hidden = false;
      // never count the owner's own visits from this browser by default
      if (localStorage.getItem('ik-an-ignore') == null) localStorage.setItem('ik-an-ignore', '1');
      load();
    });
  }

  /* ---------------- profile ---------------- */
  $('profile-btn').addEventListener('click', function () {
    $('pf-email').textContent = (auth && auth.email) || '';
    $('pf-last').textContent = auth && auth.last ? 'Last sign-in: ' + fmtDate(auth.last, true) : '';
    $('pf-ignore').checked = localStorage.getItem('ik-an-ignore') === '1';
    $('pw-msg').textContent = '';
    $('profile-dlg').showModal();
  });
  $('pf-ignore').addEventListener('change', function (e) { localStorage.setItem('ik-an-ignore', e.target.checked ? '1' : '0'); });
  $('pw-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, m = $('pw-msg');
    token().then(function (t) {
      return fetch(API + '/auth/v1/user', { method: 'PUT', headers: { apikey: KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: f.pw.value }) });
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.msg || j.message || 'Could not update the password'); }); })
      .then(function () { m.className = 'msg ok'; m.textContent = 'Password updated.'; f.reset(); })
      .catch(function (err) { m.className = 'msg'; m.textContent = err.message; });
  });
  $('logout').addEventListener('click', function () {
    token().then(function (t) { return fetch(API + '/auth/v1/logout', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + t } }); }).catch(function () {});
    saveAuth(null); showLogin('');
  });
  document.querySelectorAll('dialog [data-close]').forEach(function (b) { b.addEventListener('click', function () { b.closest('dialog').close(); }); });
  document.querySelectorAll('dialog').forEach(function (d) { d.addEventListener('click', function (e) { if (e.target === d) d.close(); }); });

  /* ---------------- tabs ---------------- */
  var tab = 'overview';
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () {
      tab = b.dataset.tab;
      document.querySelectorAll('.tabs button').forEach(function (x) { x.setAttribute('aria-selected', String(x === b)); });
      document.querySelectorAll('[data-panel]').forEach(function (p) { p.hidden = p.dataset.panel !== tab; });
      if (tab === 'realtime') realtime();
    });
  });

  /* ---------------- date range ---------------- */
  function dayStart(d) { d = new Date(d); d.setHours(0, 0, 0, 0); return d; }
  function isoDay(d) { var z = new Date(d); return z.getFullYear() + '-' + String(z.getMonth() + 1).padStart(2, '0') + '-' + String(z.getDate()).padStart(2, '0'); }
  function getRange() {
    var v = $('range').value, today = dayStart(new Date()), end = new Date(today.getTime() + 864e5), start;
    if (v === 'today') start = today;
    else if (v === 'yesterday') { start = new Date(today.getTime() - 864e5); end = today; }
    else if (v === 'custom') {
      start = $('from').value ? dayStart($('from').value + 'T00:00') : new Date(today.getTime() - 6 * 864e5);
      end = $('to').value ? new Date(dayStart($('to').value + 'T00:00').getTime() + 864e5) : end;
    } else start = new Date(today.getTime() - (+v - 1) * 864e5);
    return { start: start, end: end };
  }
  $('range').addEventListener('change', function () {
    var c = $('range').value === 'custom';
    $('custom').hidden = !c;
    if (c && !$('from').value) { $('from').value = isoDay(Date.now() - 6 * 864e5); $('to').value = isoDay(Date.now()); }
    load();
  });
  $('from').addEventListener('change', load); $('to').addEventListener('change', load);
  $('refresh').addEventListener('click', function () { load(); if (tab === 'realtime') realtime(); });

  /* ---------------- data ---------------- */
  var COLS = 'id,created_at,visitor_id,session_id,type,page,title,referrer,utm_source,utm_medium,utm_campaign,country,country_code,region,city,timezone,language,device_type,os,browser,screen,data';

  function fetchAll(query) {
    var out = [], size = 1000;
    function page(offset) {
      return rest('/rest/v1/events?' + query + '&order=created_at.asc,id.asc&limit=' + size + '&offset=' + offset).then(function (rows) {
        out = out.concat(rows);
        if (rows.length === size && out.length < 200000) return page(offset + size);
        return out;
      });
    }
    return page(0);
  }
  function inList(ids) { return '(' + ids.map(function (i) { return '"' + String(i).replace(/["\\]/g, '') + '"'; }).join(',') + ')'; }
  function fetchByIds(col, ids, extra, select) {
    var chunks = [], all = [];
    for (var i = 0; i < ids.length; i += 80) chunks.push(ids.slice(i, i + 80));
    return chunks.reduce(function (p, ch) {
      return p.then(function () {
        return rest('/rest/v1/events?select=' + (select || COLS) + '&' + col + '=in.' + encodeURIComponent(inList(ch)) + (extra || '') + '&limit=5000')
          .then(function (rows) { all = all.concat(rows); });
      });
    }, Promise.resolve()).then(function () { return all; });
  }

  // Groups raw events into sessions with their context and stats
  function buildSessions(events, starts) {
    var S = {}, order = [];
    (starts || []).forEach(function (r) { if (!S[r.session_id]) { S[r.session_id] = blank(r.session_id, r.visitor_id); order.push(r.session_id); } S[r.session_id].ctx = r; });
    function blank(sid, vid) { return { id: sid, visitor: vid, ctx: null, first: null, last: null, events: [], pages: [], views: 0, clicks: 0, engaged: 0, actions: 0, inRange: false }; }
    events.forEach(function (e) {
      var s = S[e.session_id];
      if (!s) { s = S[e.session_id] = blank(e.session_id, e.visitor_id); order.push(e.session_id); }
      s.inRange = true;
      s.events.push(e);
      if (!s.first || e.created_at < s.first) s.first = e.created_at;
      if (!s.last || e.created_at > s.last) s.last = e.created_at;
      if (e.type === 'session_start') s.ctx = e;
      else if (e.type === 'page_view') { s.views++; s.pages.push(e.page); }
      else if (e.type === 'click') s.clicks++;
      else if (e.type === 'engagement') s.engaged += (e.data && +e.data.ms) || 0;
      else if (e.type === 'contact' || e.type === 'download') s.actions++;
    });
    return order.map(function (k) { return S[k]; }).filter(function (s) { return s.inRange; }).map(function (s) {
      var c = s.ctx || {};
      s.country = c.country || 'Unknown'; s.cc = c.country_code || '';
      s.city = c.city ? c.city + (c.region && c.region !== c.city ? ', ' + c.region : '') : 'Unknown';
      s.device = c.device_type || 'Unknown'; s.os = c.os || 'Unknown'; s.browser = c.browser || 'Unknown';
      s.screen = c.screen || 'Unknown'; s.lang = c.language || 'Unknown'; s.tz = c.timezone || '';
      s.channel = channel(c); s.source = sourceOf(c);
      s.start = c.created_at || s.first;
      s.isEngaged = s.engaged >= 10000 || s.views >= 2 || s.actions > 0;
      return s;
    });
  }
  var SOCIAL = /(facebook|fb\.|instagram|linkedin|lnkd\.in|t\.co$|twitter|x\.com|behance|dribbble|pinterest|tiktok|youtube|whatsapp|snapchat|reddit|threads)/i;
  var SEARCH = /(google\.|bing\.|duckduckgo|yahoo\.|yandex|ecosia|baidu|qwant|startpage|brave)/i;
  function channel(c) {
    var m = (c.utm_medium || '').toLowerCase(), h = host(c.referrer || '');
    if (/cpc|ppc|paid/.test(m)) return 'Paid';
    if (/mail/.test(m)) return 'Email';
    if (/social/.test(m) || SOCIAL.test(h) || (c.utm_source && SOCIAL.test(c.utm_source))) return 'Social';
    if (SEARCH.test(h)) return 'Organic search';
    if (c.utm_source) return 'Campaign';
    if (h) return 'Referral';
    return 'Direct';
  }
  function sourceOf(c) { return c.utm_source || host(c.referrer || '') || '(direct)'; }

  var STATE = { events: [], sessions: [], prev: null, range: null, newVisitors: {} };
  var loading = 0;

  function load() {
    if (!auth) return;
    var my = ++loading, r = getRange();
    var len = r.end - r.start, pStart = new Date(r.start - len);
    status('Loading…');
    var q = 'select=' + COLS + '&created_at=gte.' + r.start.toISOString() + '&created_at=lt.' + r.end.toISOString();
    var qPrev = 'select=session_id,visitor_id,type,page,data,created_at&created_at=gte.' + pStart.toISOString() + '&created_at=lt.' + r.start.toISOString();
    Promise.all([fetchAll(q), fetchAll(qPrev)]).then(function (res) {
      var events = res[0], prev = res[1];
      var have = {}; events.forEach(function (e) { if (e.type === 'session_start') have[e.session_id] = 1; });
      var missing = Object.keys(events.reduce(function (m, e) { if (!have[e.session_id]) m[e.session_id] = 1; return m; }, {}));
      var vids = Object.keys(events.reduce(function (m, e) { if (e.type === 'session_start') m[e.visitor_id] = 1; return m; }, {}));
      return Promise.all([
        missing.length ? fetchByIds('session_id', missing, '&type=eq.session_start') : [],
        vids.length ? fetchByIds('visitor_id', vids, '&type=eq.session_start&created_at=lt.' + r.start.toISOString(), 'visitor_id') : []
      ]).then(function (extra) {
        if (my !== loading) return;
        var seenBefore = {}; extra[1].forEach(function (e) { seenBefore[e.visitor_id] = 1; });
        var newV = {}; vids.forEach(function (v) { if (!seenBefore[v]) newV[v] = 1; });
        STATE = { events: events, sessions: buildSessions(events, extra[0]), prev: buildSessions(prev, []), range: r, newVisitors: newV };
        render();
        status(events.length ? 'Showing ' + fmtN(events.length) + ' events · updated ' + fmtTime(new Date()) : 'No data for this period yet. Visits appear here a few seconds after they happen.');
      });
    }).catch(function (e) { if (my === loading && auth) status(e.message, true); });
  }

  /* ---------------- generic renderers ---------------- */
  // rows: [{label(html), values:[...], onclick?:sessionId}] ; cols: ['Name','Users',...]
  function table(el, cols, rows, opts) {
    opts = opts || {};
    el = typeof el === 'string' ? $(el) : el;
    if (!rows.length) { el.innerHTML = '<p class="empty">No data yet.</p>'; return; }
    var limit = opts.limit || 10, shown = rows.slice(0, el.dataset.all ? rows.length : limit);
    var max = Math.max.apply(null, rows.map(function (r) { return +r.values[0] || 0; })) || 1;
    var html = '<div class="scroll-x"><table class="tbl"><thead><tr>' + cols.map(function (c) { return '<th scope="col">' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>';
    shown.forEach(function (r, i) {
      html += '<tr' + (r.sid ? ' class="row" data-sid="' + esc(r.sid) + '" tabindex="0"' : '') + '>';
      html += '<td' + (opts.bars === false ? '' : ' class="bar"') + '>' + r.label + (opts.bars === false ? '' : '<i style="width:' + Math.max(2, (+r.values[0] || 0) / max * 100) + '%"></i>') + '</td>';
      r.values.forEach(function (v, j) { html += '<td>' + esc(r.fmt ? r.fmt[j] : (typeof v === 'number' ? fmtN(v) : v)) + '</td>'; });
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    if (rows.length > limit) html += '<button class="more" type="button">' + (el.dataset.all ? 'Show less' : 'Show all ' + rows.length) + '</button>';
    el.innerHTML = html;
    var more = el.querySelector('.more');
    if (more) more.addEventListener('click', function () { if (el.dataset.all) delete el.dataset.all; else el.dataset.all = '1'; table(el, cols, rows, opts); });
    el.querySelectorAll('tr.row').forEach(function (tr) {
      var go = function () { openSession(tr.dataset.sid); };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    });
  }
  // Group sessions by key → rows with users / sessions / engaged-time
  function bySession(key, labelFn) {
    var g = {};
    STATE.sessions.forEach(function (s) {
      var k = typeof key === 'function' ? key(s) : s[key];
      var x = g[k] || (g[k] = { k: k, users: {}, sessions: 0, engaged: 0, eng: 0, s: s });
      x.users[s.visitor] = 1; x.sessions++; x.engaged += s.engaged; if (s.isEngaged) x.eng++;
    });
    return Object.keys(g).map(function (k) { var x = g[k]; x.u = Object.keys(x.users).length; return x; })
      .sort(function (a, b) { return b.u - a.u || b.sessions - a.sessions; })
      .map(function (x) {
        return { label: labelFn ? labelFn(x) : esc(x.k), values: [x.u, x.sessions, x.eng / x.sessions, x.engaged / x.sessions],
          fmt: [fmtN(x.u), fmtN(x.sessions), fmtPct(x.eng / x.sessions), fmtDur(x.engaged / x.sessions)] };
      });
  }
  var GROUP_COLS = function (n) { return [n, 'Users', 'Sessions', 'Engagement rate', 'Avg. engaged time']; };

  function pageStats() {
    var g = {};
    STATE.events.forEach(function (e) {
      if (e.type !== 'page_view' && e.type !== 'engagement') return;
      var k = pageLabel(e.page), x = g[k] || (g[k] = { k: k, title: '', views: 0, users: {}, ms: 0, scroll: 0, n: 0 });
      if (e.type === 'page_view') { x.views++; x.users[e.visitor_id] = 1; if (e.title) x.title = e.title; }
      else { x.ms += +(e.data && e.data.ms) || 0; if (e.data && e.data.scroll != null) { x.scroll += +e.data.scroll; x.n++; } }
    });
    return Object.keys(g).map(function (k) { var x = g[k]; x.u = Object.keys(x.users).length; return x; })
      .filter(function (x) { return x.views; }).sort(function (a, b) { return b.views - a.views; });
  }
  function pageCell(k, title) { return '<b>' + esc(k) + '</b>' + (title ? '<br><span class="muted small">' + esc(title) + '</span>' : ''); }

  /* ---------------- render ---------------- */
  var metric = 'users';
  document.querySelectorAll('#metric button').forEach(function (b) {
    b.addEventListener('click', function () {
      metric = b.dataset.m;
      document.querySelectorAll('#metric button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      renderTrend();
    });
  });

  function totals(sessions, events) {
    var users = {}, views = 0, engaged = 0, eng = 0;
    sessions.forEach(function (s) { users[s.visitor] = 1; engaged += s.engaged; if (s.isEngaged) eng++; views += s.views; });
    var n = sessions.length;
    return { users: Object.keys(users).length, sessions: n, views: views, avg: n ? engaged / n : 0, rate: n ? eng / n : NaN, bounce: n ? 1 - eng / n : NaN,
      contacts: events.filter(function (e) { return e.type === 'contact' || e.type === 'download'; }).length };
  }

  function render() {
    var T = totals(STATE.sessions, STATE.events), P = totals(STATE.prev, []);
    P.contacts = NaN;
    var newU = Object.keys(STATE.newVisitors).length;
    function k(name, val, cur, prev, inverse) {
      var d = '';
      if (isFinite(prev) && prev > 0 && isFinite(cur)) {
        var ch = (cur - prev) / prev, up = ch > 0.005, down = ch < -0.005;
        var cls = !up && !down ? 'flat' : ((up !== !!inverse) ? 'up' : 'down');
        d = '<span class="delta ' + cls + '">' + (up ? '▲ ' : down ? '▼ ' : '') + Math.abs(Math.round(ch * 100)) + '% vs previous period</span>';
      }
      return '<div class="kpi"><span>' + esc(name) + '</span><b>' + esc(val) + '</b>' + d + '</div>';
    }
    $('kpis').innerHTML =
      k('Users', fmtN(T.users), T.users, P.users) +
      k('New users', fmtN(newU)) +
      k('Sessions', fmtN(T.sessions), T.sessions, P.sessions) +
      k('Page views', fmtN(T.views), T.views, P.views) +
      k('Avg. engaged time', fmtDur(T.avg), T.avg, P.avg) +
      k('Engagement rate', fmtPct(T.rate), T.rate, P.rate) +
      k('Bounce rate', fmtPct(T.bounce), T.bounce, P.bounce, true) +
      k('Contacts & CV downloads', fmtN(T.contacts));

    renderTrend();

    var ps = pageStats();
    var pageRows = ps.map(function (x) {
      return { label: pageCell(x.k, x.title), values: [x.views, x.u, x.ms / x.views, x.n ? x.scroll / x.n : 0],
        fmt: [fmtN(x.views), fmtN(x.u), fmtDur(x.ms / x.views), x.n ? Math.round(x.scroll / x.n) + '%' : '—'] };
    });
    table('ov-pages', ['Page', 'Views', 'Users'], pageRows.map(function (r) { return { label: r.label, values: r.values.slice(0, 2), fmt: r.fmt.slice(0, 2) }; }), { limit: 7 });
    table('pages', ['Page', 'Views', 'Users', 'Avg. time on page', 'Avg. scroll'], pageRows, { limit: 25 });

    var land = {}, exit = {};
    STATE.sessions.forEach(function (s) { if (s.pages.length) { inc(land, pageLabel(s.pages[0])); inc(exit, pageLabel(s.pages[s.pages.length - 1])); } });
    table('landing', ['Landing page', 'Sessions'], countRows(land));
    table('exits', ['Exit page', 'Sessions'], countRows(exit));

    var srcRows = bySession('source');
    table('ov-sources', ['Source', 'Users', 'Sessions'], cut2(srcRows), { limit: 7 });
    table('channels', GROUP_COLS('Channel'), bySession('channel'));
    table('referrers', GROUP_COLS('Source'), srcRows, { limit: 15 });
    table('campaigns', GROUP_COLS('Source / medium / campaign'), bySession(function (s) {
      var c = s.ctx || {}; return c.utm_source || c.utm_medium || c.utm_campaign ? [c.utm_source || '—', c.utm_medium || '—', c.utm_campaign || '—'].join(' / ') : null;
    }).filter(function (r) { return r.label !== 'null'; }));

    var ctry = function (x) { return esc(flag(x.s.cc) + x.k); };
    table('ov-countries', ['Country', 'Users', 'Sessions'], cut2(bySession('country', ctry)), { limit: 7 });
    table('countries', GROUP_COLS('Country'), bySession('country', ctry), { limit: 20 });
    table('cities', GROUP_COLS('City'), bySession(function (s) { return s.city === 'Unknown' ? 'Unknown' : s.city + ' · ' + s.country; },
      function (x) { return esc(flag(x.s.cc) + x.k); }), { limit: 20 });
    table('languages', GROUP_COLS('Language'), bySession('lang'));

    table('ov-devices', ['Device', 'Users', 'Sessions'], cut2(bySession('device', devLabel)));
    table('devices', GROUP_COLS('Device'), bySession('device', devLabel));
    table('os', GROUP_COLS('Operating system'), bySession('os'));
    table('browsers', GROUP_COLS('Browser'), bySession('browser'));
    table('screens', GROUP_COLS('Screen'), bySession('screen'));

    renderHours();
    renderSessions();
    renderLatest();
    renderClicks();
  }
  function cut2(rows) { return rows.map(function (r) { return { label: r.label, values: r.values.slice(0, 2), fmt: r.fmt.slice(0, 2) }; }); }
  function countRows(map) { return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).map(function (k) { return { label: esc(k), values: [map[k]] }; }); }
  function devLabel(x) { return esc({ mobile: '📱 ', tablet: '📟 ', desktop: '🖥️ ' }[x.k] || '') + esc(x.k.charAt(0).toUpperCase() + x.k.slice(1)); }

  /* ---------- trend chart ---------- */
  function renderTrend() {
    var r = STATE.range; if (!r) return;
    var hourly = r.end - r.start <= 2 * 864e5, step = hourly ? 36e5 : 864e5;
    var buckets = [];
    for (var t = r.start.getTime(); t < r.end.getTime(); t = hourly ? t + step : dayStart(t + step * 1.5).getTime()) buckets.push({ t: t, users: {}, sessions: 0, views: 0, time: 0 });
    function idx(d) { var x = new Date(d).getTime(); for (var i = buckets.length - 1; i >= 0; i--) if (x >= buckets[i].t) return i; return 0; }
    STATE.sessions.forEach(function (s) { var b = buckets[idx(s.start)]; if (b) { b.users[s.visitor] = 1; b.sessions++; } });
    STATE.events.forEach(function (e) {
      if (e.type === 'page_view') buckets[idx(e.created_at)].views++;
      else if (e.type === 'engagement') buckets[idx(e.created_at)].time += +(e.data && e.data.ms) || 0;
    });
    var names = { users: 'Users', sessions: 'Sessions', views: 'Page views', time: 'Engaged time' };
    $('trend-title').textContent = names[metric] + ' over time';
    var pts = buckets.map(function (b) {
      var v = metric === 'users' ? Object.keys(b.users).length : metric === 'time' ? b.time / 60000 : b[metric];
      return { t: b.t, v: v, label: new Date(b.t).toLocaleString('en-GB', hourly ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short' }),
        val: metric === 'time' ? fmtDur(v * 60000) : fmtN(v) };
    });
    lineChart($('trend'), pts, names[metric], metric === 'time' ? function (v) { return Math.round(v) + 'm'; } : function (v) { return fmtN(v); });
  }

  function niceMax(m) { if (m <= 4) return 4; var p = Math.pow(10, Math.floor(Math.log10(m))), n = m / p; return (n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }

  function lineChart(el, pts, name, yfmt) {
    var W = 900, H = 260, L = 44, R = 12, Tp = 12, B = 28;
    var max = niceMax(Math.max.apply(null, pts.map(function (p) { return p.v; }).concat([1])));
    var x = function (i) { return L + (pts.length < 2 ? (W - L - R) / 2 : i * (W - L - R) / (pts.length - 1)); };
    var y = function (v) { return Tp + (H - Tp - B) * (1 - v / max); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(name) + ' over time"><g class="grid">';
    for (var i = 0; i <= 4; i++) { var v = max * i / 4; s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + esc(yfmt(v)) + '</text>'; }
    s += '</g>';
    var every = Math.ceil(pts.length / 8);
    pts.forEach(function (p, i) { if (i % every === 0) s += '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(p.label.replace(/^\w+,? /, '')) + '</text>'; });
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1); }).join(' ');
    s += '<path class="area" d="' + d + ' L' + x(pts.length - 1) + ' ' + y(0) + ' L' + x(0) + ' ' + y(0) + 'Z"/><path class="line" d="' + d + '"/>';
    if (pts.length === 1) s += '<circle class="dot" r="4" cx="' + x(0) + '" cy="' + y(pts[0].v) + '"/>';
    s += '<line class="cross" id="cx" y1="' + Tp + '" y2="' + (H - B) + '" visibility="hidden"/><circle class="dot" id="cd" r="5" visibility="hidden"/>';
    s += '<rect x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + H + '" fill="transparent" id="hit"/></svg>';
    el.innerHTML = s;
    var svg = el.querySelector('svg'), hit = svg.querySelector('#hit'), cx = svg.querySelector('#cx'), cd = svg.querySelector('#cd');
    function move(ev) {
      var b = svg.getBoundingClientRect(), px = (ev.clientX - b.left) / b.width * W;
      var i = Math.max(0, Math.min(pts.length - 1, Math.round((px - L) / ((W - L - R) / Math.max(1, pts.length - 1)))));
      var p = pts[i];
      cx.setAttribute('x1', x(i)); cx.setAttribute('x2', x(i)); cx.setAttribute('visibility', 'visible');
      cd.setAttribute('cx', x(i)); cd.setAttribute('cy', y(p.v)); cd.setAttribute('visibility', 'visible');
      tip(b.left + x(i) / W * b.width, b.top + y(p.v) / H * b.height, '<b>' + esc(p.val) + '</b> ' + esc(name.toLowerCase()) + '<br>' + esc(p.label));
    }
    hit.addEventListener('mousemove', move);
    hit.addEventListener('mouseleave', function () { cx.setAttribute('visibility', 'hidden'); cd.setAttribute('visibility', 'hidden'); tip(); });
  }

  function renderHours() {
    var h = new Array(24).fill(0);
    STATE.sessions.forEach(function (s) { h[new Date(s.start).getHours()]++; });
    var W = 600, H = 200, L = 34, B = 24, Tp = 8, max = niceMax(Math.max.apply(null, h.concat([1]))), bw = (W - L) / 24;
    var y = function (v) { return Tp + (H - Tp - B) * (1 - v / max); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Sessions by hour of day"><g class="grid">';
    for (var i = 0; i <= 2; i++) { var v = max * i / 2; s += '<line x1="' + L + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + fmtN(v) + '</text>'; }
    s += '</g>';
    h.forEach(function (v, i) {
      var bh = Math.max(v ? 2 : 0, y(0) - y(v));
      s += '<rect class="b" data-i="' + i + '" x="' + (L + i * bw + 1) + '" y="' + (y(0) - bh) + '" width="' + (bw - 2) + '" height="' + bh + '" rx="2"/>';
      s += '<rect class="hb" data-i="' + i + '" x="' + (L + i * bw) + '" y="0" width="' + bw + '" height="' + H + '" fill="transparent"/>';
      if (i % 3 === 0) s += '<text x="' + (L + i * bw + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + String(i).padStart(2, '0') + 'h</text>';
    });
    $('hours').innerHTML = s + '</svg>';
    $('hours').querySelectorAll('rect.hb').forEach(function (r) {
      var i = +r.dataset.i, bar = $('hours').querySelector('rect.b[data-i="' + i + '"]');
      r.addEventListener('mousemove', function () { var b = bar.getBoundingClientRect(); bar.classList.add('hl'); tip(b.left + b.width / 2, b.top, '<b>' + fmtN(h[i]) + '</b> sessions<br>' + String(i).padStart(2, '0') + ':00–' + String(i).padStart(2, '0') + ':59'); });
      r.addEventListener('mouseleave', function () { bar.classList.remove('hl'); tip(); });
    });
  }

  function tip(x, y, html) {
    var t = $('tip');
    if (html == null) { t.hidden = true; return; }
    t.innerHTML = html; t.style.left = x + 'px'; t.style.top = y + 'px'; t.hidden = false;
  }

  /* ---------- sessions ---------- */
  function sessionRow(s) {
    var isNew = STATE.newVisitors[s.visitor];
    return {
      sid: s.id,
      label: '<b>' + esc(fmtDate(s.start)) + '</b>' + (isNew ? '<span class="pill new">new</span>' : '<span class="pill">returning</span>') +
        '<br><span class="muted small">' + esc(flag(s.cc) + (s.city !== 'Unknown' ? s.city + ', ' : '') + s.country) + '</span>',
      values: [s.device + ' · ' + s.os, s.browser, s.source, s.views, s.engaged, s.clicks],
      fmt: [cap(s.device) + ' · ' + s.os, s.browser, s.source, fmtN(s.views), fmtDur(s.engaged), fmtN(s.clicks)]
    };
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function renderSessions() {
    var f = ($('sess-filter').value || '').toLowerCase();
    var list = STATE.sessions.slice().sort(function (a, b) { return a.start < b.start ? 1 : -1; }).filter(function (s) {
      if (!f) return true;
      return [s.city, s.country, s.device, s.os, s.browser, s.source, s.channel, s.lang, s.pages.join(' ')].join(' ').toLowerCase().indexOf(f) >= 0;
    });
    table('sessions', ['When / where', 'Device', 'Browser', 'Source', 'Pages', 'Engaged time', 'Clicks'], list.map(sessionRow), { limit: 50, bars: false });
  }
  $('sess-filter').addEventListener('input', function () { delete $('sessions').dataset.all; renderSessions(); });
  function renderLatest() {
    var list = STATE.sessions.slice().sort(function (a, b) { return a.start < b.start ? 1 : -1; });
    table('ov-latest', ['When / where', 'Device', 'Browser', 'Source', 'Pages', 'Engaged time', 'Clicks'], list.map(sessionRow), { limit: 8, bars: false });
  }

  var EVLABEL = { session_start: 'Arrived on the site', page_view: 'Viewed', engagement: 'Time on page', click: 'Clicked', scroll: 'Scrolled', outbound: 'Left to', download: 'Downloaded', contact: 'Contact', video_play: 'Played video' };
  function describe(e) {
    var d = e.data || {};
    switch (e.type) {
      case 'session_start': return [e.referrer ? 'from ' + e.referrer : 'Direct visit', e.utm_source ? 'campaign: ' + [e.utm_source, e.utm_medium, e.utm_campaign].filter(Boolean).join(' / ') : ''].filter(Boolean).join(' · ');
      case 'page_view': return pageLabel(e.page) + (e.title ? ' — ' + e.title : '');
      case 'engagement': return fmtDur(d.ms) + ' on ' + pageLabel(e.page) + (d.scroll != null ? ' · scrolled ' + d.scroll + '%' : '');
      case 'click': return '“' + (d.text || d.tag || '?') + '”' + (d.href ? ' → ' + d.href : '') + ' on ' + pageLabel(e.page);
      case 'scroll': return d.percent + '% of ' + pageLabel(e.page);
      case 'outbound': return (d.url || '') + (d.text ? ' (“' + d.text + '”)' : '');
      case 'download': return (d.file || '') + (d.text ? ' (“' + d.text + '”)' : '');
      case 'contact': return d.form ? 'Submitted the contact form' : 'Clicked ' + (d.href || '');
      case 'video_play': return d.label || d.src || '';
    }
    return '';
  }

  function openSession(sid) {
    var s = STATE.sessions.filter(function (x) { return x.id === sid; })[0] || RT.sessions.filter(function (x) { return x.id === sid; })[0];
    if (!s) return;
    var c = s.ctx || {};
    var visitorSessions = STATE.sessions.filter(function (x) { return x.visitor === s.visitor; });
    var localTime = '';
    try { if (s.tz) localTime = new Date(s.start).toLocaleString('en-GB', { timeZone: s.tz, hour: '2-digit', minute: '2-digit', weekday: 'short' }) + ' (' + s.tz + ')'; } catch (e) {}
    var facts = [
      ['Started', fmtDate(s.start, true) + ' · ' + ago(s.start)],
      ['Visitor’s local time', localTime || '—'],
      ['Location', flag(s.cc) + [c.city, c.region, c.country].filter(Boolean).join(', ') || 'Unknown'],
      ['Device', cap(s.device) + ' · ' + s.os + ' · ' + s.browser + (c.screen ? ' · ' + c.screen : '')],
      ['Language', s.lang],
      ['Came from', s.source === '(direct)' ? 'Direct (typed the address, bookmark or app)' : s.source + ' · ' + s.channel],
      ['Engaged time', fmtDur(s.engaged)],
      ['Pages / clicks', s.views + ' page' + (s.views === 1 ? '' : 's') + ' · ' + s.clicks + ' click' + (s.clicks === 1 ? '' : 's')],
      ['Visitor', (STATE.newVisitors[s.visitor] ? 'New visitor' : 'Returning visitor') + ' · ' + visitorSessions.length + ' session' + (visitorSessions.length > 1 ? 's' : '') + ' in this period'],
      ['Visitor ID', s.visitor.slice(0, 8)]
    ];
    var html = '<dl class="facts">' + facts.map(function (f) { return '<dt>' + esc(f[0]) + '</dt><dd>' + esc(f[1]) + '</dd>'; }).join('') + '</dl><h3>Timeline</h3><br><ol class="timeline">';
    var evs = s.events.slice().sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; });
    if (s.ctx && evs.indexOf(s.ctx) < 0) evs.unshift(s.ctx);
    evs.forEach(function (e) {
      html += '<li class="' + esc(e.type) + '"><time>' + esc(fmtTime(e.created_at)) + '</time> <span class="what">' + esc(EVLABEL[e.type] || e.type) + '</span><div class="det">' + esc(describe(e)) + '</div></li>';
    });
    html += '</ol>';
    if (visitorSessions.length > 1) {
      html += '<h3>Other sessions by this visitor</h3><div id="sd-other"></div>';
    }
    $('sd-title').textContent = 'Session · ' + fmtDate(s.start);
    $('sd-body').innerHTML = html;
    if (visitorSessions.length > 1) table('sd-other', ['When', 'Pages', 'Engaged'], visitorSessions.filter(function (x) { return x !== s; }).map(function (x) {
      return { sid: x.id, label: esc(fmtDate(x.start)), values: [x.views, x.engaged], fmt: [fmtN(x.views), fmtDur(x.engaged)] };
    }), { bars: false });
    if (!$('sess-dlg').open) $('sess-dlg').showModal();
    $('sess-dlg').scrollTop = 0;
  }

  /* ---------- clicks & events ---------- */
  function renderClicks() {
    var types = {}, clicks = {}, conv = {}, scroll = {}, vids = {};
    STATE.events.forEach(function (e) {
      var d = e.data || {};
      inc(types, e.type);
      if (e.type === 'click') {
        var k = (d.text || d.sel || d.tag || '?') + '\u0000' + pageLabel(e.page);
        var x = clicks[k] || (clicks[k] = { text: d.text || '(' + (d.sel || d.tag) + ')', page: pageLabel(e.page), href: d.href, n: 0, users: {} });
        x.n++; x.users[e.visitor_id] = 1;
      } else if (e.type === 'contact' || e.type === 'download' || e.type === 'outbound') {
        inc(conv, (EVLABEL[e.type]) + ': ' + (e.type === 'contact' ? (d.form ? 'contact form' : (d.href || '')) : e.type === 'download' ? (d.file || '') : host(d.url || '')));
      } else if (e.type === 'scroll') inc(scroll, pageLabel(e.page) + '\u0000' + d.percent);
      else if (e.type === 'video_play') inc(vids, d.label || d.src || '?');
    });
    table('evcounts', ['Event', 'Count'], Object.keys(types).sort(function (a, b) { return types[b] - types[a]; }).map(function (k) {
      return { label: esc(EVLABEL[k] || k) + ' <span class="muted small">' + esc(k) + '</span>', values: [types[k]] };
    }));
    table('conversions', ['Action', 'Count'], countRows(conv));
    table('clicks', ['Element', 'Clicks', 'Users', 'Page'], Object.keys(clicks).map(function (k) { return clicks[k]; }).sort(function (a, b) { return b.n - a.n; }).map(function (x) {
      var u = Object.keys(x.users).length;
      return { label: '<b>' + esc(x.text) + '</b>' + (x.href ? '<br><span class="muted small">' + esc(x.href) + '</span>' : ''), values: [x.n, u, x.page] };
    }), { limit: 25 });
    var sc = {};
    Object.keys(scroll).forEach(function (k) { var p = k.split('\u0000'); (sc[p[0]] = sc[p[0]] || { 25: 0, 50: 0, 75: 0, 90: 0 })[p[1]] = scroll[k]; });
    table('scrolls', ['Page', '25%', '50%', '75%', '90%'], Object.keys(sc).sort(function (a, b) { return sc[b][25] - sc[a][25]; }).map(function (k) {
      return { label: esc(k), values: [sc[k][25], sc[k][50], sc[k][75], sc[k][90]] };
    }), { limit: 15 });
    table('videos', ['Video', 'Plays'], countRows(vids));
  }

  /* ---------- CSV export ---------- */
  $('export').addEventListener('click', function () {
    var cols = COLS.split(',');
    var csv = [cols.join(',')].concat(STATE.events.map(function (e) {
      return cols.map(function (c) { var v = e[c]; if (v && typeof v === 'object') v = JSON.stringify(v); v = v == null ? '' : String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }).join(',');
    })).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'analytics-' + isoDay(STATE.range.start) + '_' + isoDay(STATE.range.end - 1) + '.csv';
    a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  /* ---------- realtime ---------- */
  var RT = { sessions: [] }, rtTimer;
  function realtime() {
    clearTimeout(rtTimer);
    if (tab !== 'realtime' || !auth) return;
    var since = new Date(Date.now() - 30 * 60000).toISOString();
    fetchAll('select=' + COLS + '&created_at=gte.' + since).then(function (events) {
      var have = {}; events.forEach(function (e) { if (e.type === 'session_start') have[e.session_id] = 1; });
      var missing = Object.keys(events.reduce(function (m, e) { if (!have[e.session_id]) m[e.session_id] = 1; return m; }, {}));
      return (missing.length ? fetchByIds('session_id', missing, '&type=eq.session_start') : Promise.resolve([])).then(function (starts) {
        var sessions = buildSessions(events, starts);
        var cutoff = new Date(Date.now() - 5 * 60000).toISOString();
        var active = sessions.filter(function (s) { return s.last >= cutoff; }).sort(function (a, b) { return a.last < b.last ? 1 : -1; });
        RT.sessions = sessions;
        var users = {}; active.forEach(function (s) { users[s.visitor] = 1; });
        $('rt-count').textContent = Object.keys(users).length;
        table('rt-list', ['Visitor', 'Now on', 'Device', 'Source', 'Last activity'], active.map(function (s) {
          return { sid: s.id, label: esc(flag(s.cc) + (s.city !== 'Unknown' ? s.city + ', ' : '') + s.country),
            values: [pageLabel(s.pages[s.pages.length - 1]), cap(s.device) + ' · ' + s.browser, s.source, ago(s.last)] };
        }), { bars: false, limit: 50 });
        var recent = events.slice().reverse().filter(function (e) { return e.type !== 'engagement'; });
        var sById = {}; sessions.forEach(function (s) { sById[s.id] = s; });
        table('rt-events', ['Event', 'Where', 'Time'], recent.map(function (e) {
          var s = sById[e.session_id] || {};
          return { sid: e.session_id, label: '<b>' + esc(EVLABEL[e.type] || e.type) + '</b> <span class="muted small">' + esc(describe(e)) + '</span>',
            values: [flag(s.cc) + (s.country || ''), fmtTime(e.created_at)] };
        }), { bars: false, limit: 30 });
      });
    }).catch(function (e) { status(e.message, true); })
      .then(function () { rtTimer = setTimeout(realtime, 20000); });
  }

  /* ---------- start ---------- */
  if (auth) enter().catch(function (e) { if (auth) showLogin(e.message); });
  else showLogin('');
})();
