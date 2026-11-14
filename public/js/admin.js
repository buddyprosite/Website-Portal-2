(function () {
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, props) {
    var e = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    });
    function add(c) {
      if (c == null || c === false) return;
      if (Array.isArray(c)) return c.forEach(add);
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    for (var i = 2; i < arguments.length; i++) add(arguments[i]);
    return e;
  }

  function api(path, method, body) {
    var init = { method: method || 'GET', credentials: 'same-origin', headers: {} };
    if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); if (!method) init.method = 'POST'; }
    return fetch('/admin/api' + path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && path !== '/login') { showLogin(); throw new Error('Signed out'); }
        if (!r.ok) throw new Error(j.error || 'Something went wrong.');
        return j;
      });
    });
  }

  function toast(msg, bad) {
    var t = el('div', { class: 'toast' + (bad ? ' bad' : ''), text: msg });
    $('toasts').appendChild(t);
    setTimeout(function () { t.remove(); }, 3200);
  }
  function fail(e) { if (e.message !== 'Signed out') toast(e.message, true); }

  function modal(title, body, foot) {
    var m = el('div', { class: 'modal', onclick: function (e) { if (e.target === m) close(); } },
      el('div', { class: 'box' }, el('h3', { text: title }), body, foot));
    function close() { m.remove(); }
    document.body.appendChild(m);
    return { close: close, node: m };
  }

  function fmtDate(ts) {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function fmtTime(ts) {
    return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  var ICONS = {
    rentals: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    languages: '<path d="M4 5h8M8 3v2M5 9c1.5 3 4 5 7 6M11 5c-.5 4-3 8-7 10M13 21l4-10 4 10M14.5 18h5"/>',
    mailbox: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    logs: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    signout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  };
  function icon(name) {
    return el('span', { class: 'ico', html: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>' });
  }

  var NAV = [
    ['Main menu', [['rentals', 'Rentals']]],
    ['Manage', [['languages', 'Languages'], ['mailbox', 'Mailbox']]],
    ['System', [['settings', 'Settings'], ['logs', 'Logs']]],
  ];
  var TITLES = { rentals: 'Rentals', languages: 'Languages', mailbox: 'Mailbox', settings: 'Settings', logs: 'Logs' };
  var current = 'rentals';
  var brand = 'Buddy Pro';
  var menuOpen = false;
  var menuBtn = null;

  function setMenu(open) {
    menuOpen = open;
    $('msheet').classList.toggle('on', open);
    $('mdim').classList.toggle('on', open);
    document.body.classList.toggle('menu-open', open);
    if (menuBtn) {
      menuBtn.classList.toggle('on', open);
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    }
  }
  function closeMenu() { setMenu(false); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('resize', function () { if (window.innerWidth > 720 && menuOpen) closeMenu(); });

  function logoEl() {
    return el('span', { class: 'logo', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 3L4 14h7l-1 7 9-11h-7l1-7z"/></svg>' });
  }

  function navItems() {
    var out = [];
    NAV.forEach(function (g) {
      out.push(el('div', { class: 'grp', text: g[0] }));
      g[1].forEach(function (t) {
        out.push(el('button', { class: 'nav' + (t[0] === current ? ' on' : ''), type: 'button', 'data-tab': t[0], onclick: function () { closeMenu(); go(t[0]); } }, icon(t[0]), t[1]));
      });
    });
    out.push(el('div', { class: 'grp', text: 'Account' }));
    out.push(el('button', { class: 'nav out', type: 'button', onclick: function () { closeMenu(); api('/logout', 'POST', {}).then(showLogin); } }, icon('signout'), 'Sign out'));
    return out;
  }

  function buildShell() {
    var side = $('side');
    side.innerHTML = '';
    side.appendChild(el('div', { class: 'brand' }, logoEl(), el('span', { text: brand })));
    navItems().forEach(function (n) { side.appendChild(n); });

    var mhd = $('mhd');
    mhd.innerHTML = '';
    menuBtn = el('button', { class: 'mb', type: 'button', 'aria-label': 'Open menu', 'aria-expanded': 'false', 'aria-controls': 'msheet', onclick: function () { setMenu(!menuOpen); } },
      el('span', { class: 'ic' }, el('i'), el('i'), el('i')));
    mhd.appendChild(el('div', { class: 'brand' }, logoEl(), el('span', { id: 'mtitle', text: TITLES[current] })));
    mhd.appendChild(menuBtn);

    var sheet = $('msheet');
    sheet.innerHTML = '';
    navItems().forEach(function (n) { sheet.appendChild(n); });
    $('mdim').onclick = closeMenu;
  }

  function go(tab) {
    current = tab;
    document.querySelectorAll('.nav[data-tab]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); });
    var mt = $('mtitle');
    if (mt) mt.textContent = TITLES[tab];
    var v = $('view');
    v.innerHTML = '';
    var s = el('div', { class: 'screen' });
    v.appendChild(s);
    try {
      views[tab](s);
    } catch (e) {
      s.appendChild(el('div', { class: 'panel' }, el('h3', { text: 'This page could not load' }), el('p', { text: 'Error: ' + e.message })));
      toast('This page could not load: ' + e.message, true);
    }
  }

  /* ---------------- welcome banner ---------------- */
  function greeting() {
    var h = new Date().getHours();
    if (h >= 5 && h < 12) return 'Good morning';
    if (h >= 12 && h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  function countUp(node, to) {
    var from = parseInt(node.textContent, 10) || 0;
    if (from === to) { node.textContent = String(to); return; }
    var t0 = Date.now();
    var timer = setInterval(function () {
      var p = Math.min(1, (Date.now() - t0) / 600);
      node.textContent = String(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))));
      if (p >= 1) clearInterval(timer);
    }, 30);
  }

  function welcomeBanner(root) {
    var sum = el('p', { class: 'wsum', text: 'Loading your rentals.' });
    var mailText = el('span', { text: 'Checking mailbox' });
    var mail = el('span', { class: 'wstat' }, el('i', { class: 'dot' }), mailText);
    var today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    root.appendChild(el('div', { class: 'welcome' },
      el('div', { class: 'wtext' },
        el('span', { class: 'tagp', text: 'ADMIN DASHBOARD' }),
        el('h1', { text: greeting() + ', welcome back' }),
        sum),
      el('div', { class: 'wside' }, el('div', { class: 'wdate', text: today }), mail)));
    api('/mailbox').then(function (d) {
      var on = d.status && d.status.connected;
      mail.className = 'wstat ' + (on ? 'ok' : 'bad');
      mailText.textContent = on ? 'Mailbox connected' : 'Mailbox not connected';
    }).catch(function () { mailText.textContent = 'Mailbox status unknown'; });
    return function (c) {
      var need = c.expiring + c.expired;
      sum.textContent = c.total + (c.total === 1 ? ' rental' : ' rentals') + ' in total. ' +
        (need ? need + (need === 1 ? ' needs' : ' need') + ' your attention.' : 'Everything is up to date.');
    };
  }

  /* ---------------- rentals ---------------- */
  function rentalsView(root) {
    var state = { data: null, sel: {}, q: '', status: 'all' };
    var counters = el('div', { class: 'counters' });
    var nums = {};
    [['active', 'Active', 'a'], ['expiring', 'Expiring soon', 'w'], ['expired', 'Expired', 'x'], ['paused', 'Paused', '']].forEach(function (x) {
      nums[x[0]] = el('b', { text: '0' });
      counters.appendChild(el('div', { class: 'counter ' + x[2] }, nums[x[0]], el('span', { text: x[1] })));
    });
    var firstPaint = true;
    var tbody = el('tbody');
    var foot = el('div', { class: 'tfoot' });
    var selCount = el('span', { text: '0 selected' });
    var selAll = el('button', { class: 'selbtn', type: 'button', 'aria-pressed': 'false', text: 'Select all' });
    var extDays = el('input', { class: 'input', type: 'number', min: '1', max: '3650', value: '30' });

    function ids() { return Object.keys(state.sel).filter(function (k) { return state.sel[k]; }).map(Number); }
    function doAction(action, list, extra) {
      if (!list.length) return toast('Select at least one rental.', true);
      if (action === 'delete' && !confirm('Delete ' + list.length + ' rental' + (list.length > 1 ? 's' : '') + '? This cannot be undone.')) return;
      var body = { ids: list, action: action };
      if (action === 'extend') body.days = extra || extDays.value;
      api('/rentals/action', 'POST', body).then(function () {
        var names = { extend: 'Extended', pause: 'Paused', resume: 'Resumed', delete: 'Deleted' };
        toast(names[action] + ' ' + list.length + (list.length > 1 ? ' rentals' : ' rental'));
        state.sel = {};
        load();
      }).catch(fail);
    }

    function visible() {
      var q = state.q.toLowerCase();
      return state.data.rentals.filter(function (r) {
        if (q && r.email.indexOf(q) < 0) return false;
        if (state.status === 'all') return true;
        if (state.status === 'expiring') return r.expiringSoon;
        return r.status === state.status;
      });
    }

    function paint() {
      var c = state.data.counts;
      ['active', 'expiring', 'expired', 'paused'].forEach(function (k) { countUp(nums[k], c[k]); });
      setSummary(c);
      var list = visible();
      tbody.innerHTML = '';
      if (!list.length) tbody.appendChild(el('tr', { class: 'none' }, el('td', { class: 'emptyrow', colspan: '6', text: state.data.rentals.length ? 'No rentals match.' : 'No rentals yet. Use Add email or Bulk add.' })));
      list.forEach(function (r, i) {
        var cb = el('input', { type: 'checkbox', 'aria-label': 'Select ' + r.email, onchange: function () { state.sel[r.id] = cb.checked; sync(); } });
        cb.checked = !!state.sel[r.id];
        var label = r.status === 'expired' ? 'expired' : r.expiringSoon ? 'expiring' : r.status;
        var left = r.status === 'expired' ? ' (ended)' : ' (' + r.daysLeft + 'd)';
        var n = String(i + 1);
        var row;
        tbody.appendChild(row = el('tr', null,
          el('td', { class: 'sr', text: n }),
          el('td', { class: 'ck' }, cb),
          el('td', { class: 'em', 'data-sr': n, text: r.email }),
          el('td', { class: 'ex' }, fmtDate(r.expiresAt), el('span', { class: 'muted', text: left })),
          el('td', { class: 'st' }, el('span', { class: 'badge ' + label, text: label })),
          el('td', { class: 'ac' }, el('div', { class: 'acts' },
            el('button', { class: 'btn ghost sm', text: 'Extend', onclick: function () { doAction('extend', [r.id]); } }),
            el('button', { class: 'btn ghost sm', text: r.status === 'paused' ? 'Resume' : 'Pause', onclick: function () { doAction(r.status === 'paused' ? 'resume' : 'pause', [r.id]); } }),
            el('button', { class: 'btn danger sm', text: 'Delete', onclick: function () { doAction('delete', [r.id]); } })))));
        if (firstPaint) row.style.animationDelay = Math.min(i, 12) * 40 + 'ms';
      });
      firstPaint = false;
      foot.textContent = list.length ? 'Showing ' + list.length + ' of ' + state.data.rentals.length + (list.length > 8 ? '. Scroll for more.' : '') : '';
      sync();
    }
    function sync() {
      var n = ids().length;
      selCount.textContent = n + ' selected';
      var list = visible();
      var all = list.length > 0 && list.every(function (r) { return state.sel[r.id]; });
      selAll.textContent = all ? 'Clear all' : 'Select all';
      selAll.classList.toggle('on', all);
      selAll.setAttribute('aria-pressed', all ? 'true' : 'false');
    }
    selAll.addEventListener('click', function () {
      var list = visible();
      var all = list.length > 0 && list.every(function (r) { return state.sel[r.id]; });
      list.forEach(function (r) { state.sel[r.id] = !all; });
      paint();
    });
    function load() { api('/rentals').then(function (d) { state.data = d; paint(); }).catch(fail); }

    var search = el('input', { class: 'input grow', placeholder: 'Search email', oninput: function () { state.q = search.value.trim(); paint(); } });
    var statusSel = el('select', { class: 'select', onchange: function () { state.status = statusSel.value; paint(); } },
      el('option', { value: 'all', text: 'All' }), el('option', { value: 'active', text: 'Active' }), el('option', { value: 'expiring', text: 'Expiring soon' }),
      el('option', { value: 'expired', text: 'Expired' }), el('option', { value: 'paused', text: 'Paused' }));

    var setSummary = welcomeBanner(root);
    root.appendChild(el('div', { class: 'pt' }, el('h2', { text: 'Rentals' })));
    root.appendChild(counters);
    root.appendChild(el('div', { class: 'bar2' }, search, statusSel,
      el('button', { class: 'btn ghost', text: 'Add email', onclick: function () { addModal(load); } }),
      el('button', { class: 'btn', text: 'Bulk add', onclick: function () { bulkModal(load); } })));
    root.appendChild(el('div', { class: 'bulkbar' }, el('span', { text: 'Days for extend:' }), extDays, selCount,
      el('button', { class: 'btn ghost sm', text: 'Extend selected', onclick: function () { doAction('extend', ids()); } }),
      el('button', { class: 'btn ghost sm', text: 'Pause', onclick: function () { doAction('pause', ids()); } }),
      el('button', { class: 'btn ghost sm', text: 'Resume', onclick: function () { doAction('resume', ids()); } }),
      el('button', { class: 'btn danger sm', text: 'Delete', onclick: function () { doAction('delete', ids()); } })));
    root.appendChild(el('div', { class: 'tw' }, el('div', { class: 'sc' }, el('table', { class: 'tbl rt' },
      el('thead', null, el('tr', null, el('th', { class: 'sr', text: 'Sr no' }), el('th', { class: 'ck' }, selAll), el('th', { text: 'Email' }), el('th', { text: 'Expires' }), el('th', { text: 'Status' }), el('th'))), tbody))));
    root.appendChild(foot);
    load();
  }

  function addModal(done) {
    var email = el('input', { class: 'input', type: 'email', placeholder: 'name@yourdomain.com', autocomplete: 'off' });
    var days = el('input', { class: 'input', type: 'number', min: '1', max: '3650', value: '30' });
    var err = el('div', { class: 'err' });
    var m;
    var save = el('button', { class: 'btn', text: 'Add email', onclick: function () {
      api('/rentals', 'POST', { email: email.value, days: days.value }).then(function () { m.close(); toast('Rental added'); done(); }).catch(function (e) { err.textContent = e.message; });
    } });
    m = modal('Add email', el('div', null,
      el('label', { class: 'f' }, el('span', { text: 'Email' }), email),
      el('label', { class: 'f' }, el('span', { text: 'Days until expiry' }), days), err),
      el('div', { class: 'foot' }, el('button', { class: 'btn ghost', text: 'Cancel', onclick: function () { m.close(); } }), save));
    email.focus();
  }

  function bulkModal(done) {
    var ta = el('textarea', { class: 'textarea', placeholder: 'a@yourdomain.com\nb@yourdomain.com, 60\nc@yourdomain.com', rows: '7' });
    var days = el('input', { class: 'input', type: 'number', min: '1', max: '3650', value: '30' });
    var dup = el('select', { class: 'select' }, el('option', { value: 'skip', text: 'Skip duplicates' }), el('option', { value: 'extend', text: 'Extend duplicates by the days above' }));
    var info = el('div', { class: 'muted sm', text: 'Paste one email per line. Add a comma and a number to give that line its own days.' });
    var err = el('div', { class: 'err' });
    var m;
    var timer;
    function preview() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (!ta.value.trim()) { info.textContent = 'Paste one email per line. Add a comma and a number to give that line its own days.'; return; }
        api('/rentals/bulk/preview', 'POST', { text: ta.value, days: days.value }).then(function (r) {
          var nd = r.valid.filter(function (v) { return v.duplicate; }).length;
          info.textContent = (r.valid.length - nd) + ' new · ' + nd + ' already added · ' + r.invalid.length + ' invalid';
          err.textContent = '';
        }).catch(function (e) { info.textContent = e.message; });
      }, 250);
    }
    ta.addEventListener('input', preview);
    days.addEventListener('input', preview);
    var go = el('button', { class: 'btn', text: 'Add emails', onclick: function () {
      api('/rentals/bulk', 'POST', { text: ta.value, days: days.value, duplicates: dup.value }).then(function (r) {
        m.close();
        toast(r.added + ' added' + (r.extended ? ', ' + r.extended + ' extended' : '') + (r.skipped ? ', ' + r.skipped + ' skipped' : '') + (r.invalid ? ', ' + r.invalid + ' invalid' : ''));
        done();
      }).catch(function (e) { err.textContent = e.message; });
    } });
    m = modal('Bulk add', el('div', null, ta,
      el('label', { class: 'f' }, el('span', { text: 'Days until expiry (default)' }), days),
      el('label', { class: 'f' }, el('span', { text: 'If an email already exists' }), dup), info, err),
      el('div', { class: 'foot' }, el('button', { class: 'btn ghost', text: 'Cancel', onclick: function () { m.close(); } }), go));
    ta.focus();
  }

  /* ---------------- languages ---------------- */
  function languagesView(root) {
    var langs = [];
    var wrap = el('div');
    var unm = el('div', { class: 'lang unm' });

    function blankFilter() { return { enabled: true, option: '', subject: '', body: '', shows: 'code', linkHint: '' }; }
    function paint() {
      wrap.innerHTML = '';
      langs.forEach(function (l, li) {
        var tb = el('tbody');
        l.filters.forEach(function (f, fi) {
          var on = el('input', { type: 'checkbox', 'aria-label': 'On', onchange: function () { f.enabled = on.checked; } });
          on.checked = f.enabled;
          var shows = el('select', { class: 'select', onchange: function () { f.shows = shows.value; } }, el('option', { value: 'code', text: 'Code' }), el('option', { value: 'link', text: 'Link' }));
          shows.value = f.shows;
          function inp(key, ph) { return el('input', { class: 'input', placeholder: ph, value: f[key], oninput: function (e) { f[key] = e.target.value; } }); }
          tb.appendChild(el('tr', null, el('td', null, on), el('td', null, inp('option', 'Option')), el('td', null, inp('subject', 'Subject contains')), el('td', null, inp('body', 'Body contains (optional)')),
            el('td', null, shows), el('td', null, inp('linkHint', 'Link has... (optional)')),
            el('td', null, el('button', { class: 'btn danger sm', text: 'Remove', onclick: function () { l.filters.splice(fi, 1); paint(); } }))));
        });
        var en = el('input', { type: 'checkbox', onchange: function () { l.enabled = en.checked; } });
        en.checked = l.enabled;
        wrap.appendChild(el('div', { class: 'lang' },
          el('div', { class: 'lh' },
            el('input', { class: 'input', value: l.name, placeholder: 'Language name', oninput: function (e) { l.name = e.target.value; } }),
            el('label', null, en, 'Enabled'),
            el('button', { class: 'btn ghost sm', text: 'Duplicate', onclick: function () { langs.splice(li + 1, 0, JSON.parse(JSON.stringify(Object.assign({}, l, { name: l.name + ' copy' })))); paint(); } }),
            el('button', { class: 'btn danger sm', text: 'Delete', onclick: function () { if (confirm('Delete ' + (l.name || 'this language') + '?')) { langs.splice(li, 1); paint(); } } })),
          el('div', { class: 'wrapt' }, el('table', { class: 'flt' },
            el('thead', null, el('tr', null, ['On', 'Option', 'Subject contains', 'Body contains', 'Shows', 'Link hint', ''].map(function (h) { return el('th', { text: h }); }))), tb)),
          el('button', { class: 'btn ghost sm', text: 'Add filter', onclick: function () { l.filters.push(blankFilter()); paint(); } })));
      });
    }
    function save() {
      api('/languages', 'PUT', langs).then(function () { toast('Languages saved'); }).catch(fail);
    }
    function loadUnmatched() {
      api('/unmatched').then(function (list) {
        unm.innerHTML = '';
        unm.appendChild(el('h3', { text: 'Unmatched emails' }));
        unm.appendChild(el('p', { class: 'muted', text: 'Netflix emails from the last hour that matched no filter. Use this to find missing languages.' }));
        if (!list.length) unm.appendChild(el('div', { class: 'muted', text: 'Nothing unmatched.' }));
        list.forEach(function (m) {
          unm.appendChild(el('div', { class: 'item' }, el('div', null, el('b', { text: m.subject || '(no subject)' })),
            el('div', { class: 'muted sm', text: fmtTime(m.ts) + ' · ' + m.to }), el('div', { class: 'muted sm', text: m.snippet })));
        });
        unm.appendChild(el('button', { class: 'btn ghost sm', text: 'Refresh', onclick: loadUnmatched }));
      }).catch(fail);
    }
    root.appendChild(el('div', { class: 'pt' }, el('h2', { text: 'Languages' })));
    root.appendChild(el('p', { class: 'muted', text: 'A filter matches when the email subject contains the subject text and, if filled in, the body contains the body text. Matching ignores capitals, accents and punctuation.' }));
    root.appendChild(el('div', { class: 'bar2' },
      el('button', { class: 'btn ghost', text: 'Add language', onclick: function () { langs.push({ name: '', enabled: true, filters: [blankFilter()] }); paint(); } }),
      el('button', { class: 'btn', text: 'Save changes', onclick: save })));
    root.appendChild(wrap);
    unm.appendChild(el('h3', { text: 'Unmatched emails' }));
    unm.appendChild(el('p', { class: 'muted', text: 'Netflix emails from the last hour that matched no filter. Use this to find missing languages.' }));
    unm.appendChild(el('button', { class: 'btn ghost sm', text: 'Load unmatched emails', onclick: loadUnmatched }));
    root.appendChild(unm);
    api('/languages').then(function (d) { langs = d; paint(); }).catch(fail);
  }

  /* ---------------- mailbox ---------------- */
  function mailboxView(root) {
    var user = el('input', { class: 'input', type: 'email', placeholder: 'yourinbox@gmail.com', autocomplete: 'off' });
    var pass = el('input', { class: 'input', type: 'password', placeholder: 'App password', autocomplete: 'new-password' });
    var sender = el('input', { class: 'input', placeholder: 'netflix' });
    var pill = el('div', { class: 'pill', text: 'Checking...' });
    var result = el('div', { class: 'muted sm' });
    function status() {
      api('/mailbox').then(function (d) {
        user.value = d.user;
        sender.value = d.senderFilter;
        pass.placeholder = d.hasPassword ? 'Saved. Leave blank to keep it.' : 'App password';
        var s = d.status;
        pill.className = 'pill ' + (s.connected ? 'ok' : 'bad');
        pill.textContent = s.connected ? 'Connected. ' + s.cached + ' recent emails held' : (s.lastError || 'Not connected');
      }).catch(fail);
    }
    root.appendChild(el('div', { class: 'pt' }, el('h2', { text: 'Mailbox' })));
    root.appendChild(el('div', { class: 'panel' },
      el('h3', { text: 'Gmail inbox' }), pill,
      el('label', { class: 'f' }, el('span', { text: 'Gmail address' }), user),
      el('label', { class: 'f' }, el('span', { text: 'App password' }), pass),
      el('label', { class: 'f' }, el('span', { text: 'Only use emails from sender containing' }), sender),
      el('div', { class: 'bar2' },
        el('button', { class: 'btn ghost', text: 'Test connection', onclick: function () {
          result.textContent = 'Testing...';
          api('/mailbox/test', 'POST', { user: user.value, password: pass.value }).then(function (r) { result.textContent = r.ok ? 'Connection works.' : 'Failed: ' + r.error; }).catch(function (e) { result.textContent = e.message; });
        } }),
        el('button', { class: 'btn', text: 'Save', onclick: function () {
          api('/mailbox', 'PUT', { user: user.value, password: pass.value, senderFilter: sender.value }).then(function () { pass.value = ''; toast('Mailbox saved. Reconnecting'); setTimeout(status, 2500); }).catch(fail);
        } })),
      result,
      el('p', { class: 'muted', text: 'Create the app password in your Google account under Security, 2-Step Verification, App passwords. Then in Gmail open Settings, Forwarding and POP/IMAP, and turn IMAP on. You can change the inbox here any time.' })));
    status();
  }

  /* ---------------- settings ---------------- */
  function settingsView(root) {
    var f = {};
    function num(key, label, min, max) {
      f[key] = el('input', { class: 'input', type: 'number', min: min, max: max });
      return el('label', { class: 'f' }, el('span', { text: label }), f[key]);
    }
    f.brand = el('input', { class: 'input', maxlength: '40' });
    f.supportLabel = el('input', { class: 'input', maxlength: '40' });
    f.supportUrl = el('input', { class: 'input', placeholder: 'https://t.me/yourhandle' });
    var w = num('windowMinutes', 'Show emails from the last (minutes, 1 to 10)', 1, 10);
    var r = num('refreshSeconds', 'Customer page refreshes every (seconds, 2 to 60)', 2, 60);
    var k = num('keepMinutes', 'Keep fetching for (minutes, then ask the customer to tap Check)', 1, 240);
    var e = num('expiringDays', 'Mark rentals as expiring soon within (days)', 1, 60);
    var cpw = el('input', { class: 'input', type: 'password', placeholder: 'New password (8+ characters)', autocomplete: 'new-password' });
    var apw = el('input', { class: 'input', type: 'password', placeholder: 'New password (8+ characters)', autocomplete: 'new-password' });
    function saveSettings() {
      api('/settings', 'PUT', {
        brand: f.brand.value, supportLabel: f.supportLabel.value, supportUrl: f.supportUrl.value,
        windowMinutes: f.windowMinutes.value, refreshSeconds: f.refreshSeconds.value, keepMinutes: f.keepMinutes.value, expiringDays: f.expiringDays.value,
      }).then(function () { toast('Settings saved'); }).catch(fail);
    }
    root.appendChild(el('div', { class: 'pt' }, el('h2', { text: 'Settings' })));
    root.appendChild(el('div', { class: 'panel' }, el('h3', { text: 'Feed settings' }), w, r, k, e, el('button', { class: 'btn', text: 'Save', onclick: saveSettings })));
    root.appendChild(el('div', { class: 'panel' }, el('h3', { text: 'Branding and support' }),
      el('label', { class: 'f' }, el('span', { text: 'Site name' }), f.brand),
      el('label', { class: 'f' }, el('span', { text: 'Support button text' }), f.supportLabel),
      el('label', { class: 'f' }, el('span', { text: 'Support link (leave empty to hide the button)' }), f.supportUrl),
      el('button', { class: 'btn', text: 'Save', onclick: saveSettings })));
    root.appendChild(el('div', { class: 'panel' }, el('h3', { text: 'Customer access password' }), el('p', { text: 'Changing it signs every customer out. They need the new password.' }), cpw,
      el('div', { class: 'bar2' }, el('button', { class: 'btn', text: 'Change password', onclick: function () {
        api('/password/customer', 'POST', { password: cpw.value }).then(function () { cpw.value = ''; toast('Customer password changed'); }).catch(fail);
      } }))));
    root.appendChild(el('div', { class: 'panel' }, el('h3', { text: 'Admin password' }), apw,
      el('div', { class: 'bar2' }, el('button', { class: 'btn', text: 'Change password', onclick: function () {
        api('/password/admin', 'POST', { password: apw.value }).then(function () { toast('Admin password changed. Sign in again'); showLogin(); }).catch(fail);
      } }))));
    api('/settings').then(function (s) {
      f.brand.value = s.brand; f.supportLabel.value = s.supportLabel; f.supportUrl.value = s.supportUrl;
      f.windowMinutes.value = s.windowMinutes; f.refreshSeconds.value = s.refreshSeconds; f.keepMinutes.value = s.keepMinutes; f.expiringDays.value = s.expiringDays;
    }).catch(fail);
  }

  /* ---------------- logs ---------------- */
  function logsView(root) {
    var tb = el('tbody');
    function load() {
      api('/logs').then(function (rows) {
        tb.innerHTML = '';
        if (!rows.length) tb.appendChild(el('tr', null, el('td', { class: 'emptyrow', colspan: '5', text: 'No events yet.' })));
        rows.forEach(function (r) {
          tb.appendChild(el('tr', null, el('td', { text: fmtTime(r.ts) }), el('td', { text: r.event }), el('td', { text: r.email || '' }), el('td', { class: 'muted', text: r.detail || '' }), el('td', { class: 'muted', text: r.ip || '' })));
        });
      }).catch(fail);
    }
    root.appendChild(el('div', { class: 'pt' }, el('h2', { text: 'Logs' })));
    root.appendChild(el('div', { class: 'bar2' }, el('button', { class: 'btn ghost sm', text: 'Refresh', onclick: load }), el('span', { class: 'muted', text: 'Latest 200 events' })));
    root.appendChild(el('div', { class: 'wrapt' }, el('table', { class: 'tbl' },
      el('thead', null, el('tr', null, ['Time', 'Event', 'Email', 'Detail', 'IP'].map(function (h) { return el('th', { text: h }); }))), tb)));
    load();
  }

  var views = { rentals: rentalsView, languages: languagesView, mailbox: mailboxView, settings: settingsView, logs: logsView };

  /* ---------------- login ---------------- */
  function showLogin() {
    closeMenu();
    $('app').classList.add('hidden');
    $('login').classList.remove('hidden');
    $('apw').value = '';
    $('apw').focus();
  }
  function showApp() {
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    buildShell();
    go(current);
  }
  $('loginForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    $('loginErr').textContent = '';
    api('/login', 'POST', { password: $('apw').value }).then(showApp, function (e) {
      $('loginErr').textContent = e.message;
      var f = $('loginForm');
      f.classList.remove('shake');
      void f.offsetWidth;
      f.classList.add('shake');
    });
  });
  document.querySelectorAll('.year').forEach(function (n) { n.textContent = new Date().getFullYear(); });
  fetch('/api/public').then(function (r) { return r.json(); }).then(function (p) {
    brand = p.brand;
    document.querySelectorAll('.brandName').forEach(function (n) { n.textContent = p.brand; });
    document.title = p.brand + ' Admin';
  }).catch(function () {});
  fetch('/admin/api/session', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) { if (s.ok) showApp(); else showLogin(); }).catch(showLogin);
})();
