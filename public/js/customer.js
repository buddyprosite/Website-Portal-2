(function () {
  var $ = function (id) { return document.getElementById(id); };
  var ICON_COPY = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
  var ICON_OPEN = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M10 14L20 4M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5"/></svg>';

  var watch = null;
  var es = null;
  var pollTimer = null;
  var tickTimer = null;
  var endAt = 0;
  var cards = {};
  var skew = 0;
  var firstLoad = true;

  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', credentials: 'same-origin', headers: {} };
    if (opts.body) { init.method = 'POST'; init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; });
    });
  }

  function show(id) {
    ['gate', 'access'].forEach(function (s) { $(s).classList.toggle('hidden', s !== id); });
  }

  function setStatus(kind, text) {
    $('status').className = 'status' + (kind ? ' ' + kind : '');
    $('statusText').textContent = text;
  }

  function applyPublic(p) {
    document.querySelectorAll('.brandName').forEach(function (e) { e.textContent = p.brand; });
    document.title = p.brand + ' Access Portal';
    $('year').textContent = new Date().getFullYear();
    if (p.supportUrl) {
      var tg = /t\.me\/([A-Za-z0-9_]+)/i.exec(p.supportUrl);
      $('ownerBtn').href = p.supportUrl;
      $('ownerLabel').textContent = tg ? '@' + tg[1] : (p.supportLabel || 'Support');
      $('ownerRow').classList.remove('hidden');
    }
    $('hint').textContent = 'Showing the last ' + p.windowMinutes + ' minute' + (p.windowMinutes === 1 ? '' : 's');
  }

  function stopWatching() {
    if (es) { es.close(); es = null; }
    clearInterval(pollTimer);
    clearInterval(tickTimer);
    pollTimer = tickTimer = null;
  }

  function copyText(text, btn, label) {
    var done = function () {
      var span = btn.querySelector('span');
      span.textContent = 'Copied';
      btn.classList.add('copied');
      setTimeout(function () { span.textContent = label; btn.classList.remove('copied'); }, 1300);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else fallback();
    function fallback() {
      var t = document.createElement('textarea');
      t.value = text;
      t.setAttribute('readonly', '');
      t.className = 'offscreen';
      document.body.appendChild(t);
      t.select();
      try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ }
      document.body.removeChild(t);
    }
  }

  function button(label, icon, cls, fn) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn ' + cls;
    b.innerHTML = icon + '<span></span>';
    b.querySelector('span').textContent = label;
    b.addEventListener('click', function () { fn(b); });
    return b;
  }

  function clock(ts) {
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  }

  function ago(sec) {
    if (sec < 60) return sec + 's ago';
    return Math.floor(sec / 60) + ' min ago';
  }

  function fmt(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }

  function makeCard(r) {
    var isLink = r.shows !== 'code';
    var el = document.createElement('div');
    el.className = 'card new' + (isLink ? ' big' : '');
    setTimeout(function () { el.classList.remove('new'); }, 1600);

    var line = document.createElement('div');
    line.className = 'line';
    var left = document.createElement('div');
    left.className = 'left';

    var lb = document.createElement('div');
    lb.className = 'lb';
    lb.appendChild(document.createTextNode(r.option));
    if (!firstLoad) {
      var tag = document.createElement('span');
      tag.className = 'newtag';
      tag.textContent = 'NEW';
      lb.appendChild(tag);
      setTimeout(function () { tag.remove(); }, 5000);
    }
    left.appendChild(lb);

    var acts = document.createElement('div');
    acts.className = 'acts';

    if (!isLink) {
      var code = document.createElement('div');
      code.className = 'code';
      r.value.split('').forEach(function (ch, i) {
        var s = document.createElement('span');
        s.className = 'ch';
        s.textContent = ch;
        s.style.animationDelay = (i * 70 + 120) + 'ms';
        code.appendChild(s);
      });
      left.appendChild(code);
      acts.appendChild(button('Copy code', ICON_COPY, 'ghost sm', function (b) { copyText(r.value, b, 'Copy code'); }));
    } else {
      var title = document.createElement('div');
      title.className = 'ttl';
      title.textContent = 'Your link is ready';
      left.appendChild(title);
      acts.appendChild(button('Copy link', ICON_COPY, 'ghost', function (b) { copyText(r.value, b, 'Copy link'); }));
      var openBtn = button('Open', ICON_OPEN, 'solid', function () { window.open(r.value, '_blank', 'noopener,noreferrer'); });
      if (!firstLoad) openBtn.classList.add('attn');
      acts.appendChild(openBtn);
    }

    var meta = document.createElement('div');
    meta.className = 'tm';
    var when = document.createElement('b');
    when.textContent = clock(r.ts);
    var rest = document.createElement('span');
    meta.appendChild(when);
    meta.appendChild(rest);
    left.appendChild(meta);

    line.appendChild(left);
    line.appendChild(acts);
    el.appendChild(line);

    var bar = document.createElement('div');
    bar.className = 'bar';
    var fill = document.createElement('i');
    bar.appendChild(fill);
    el.appendChild(bar);
    return { el: el, rest: rest, fill: fill };
  }

  function renderEmpty() {
    var box = $('results');
    var has = box.querySelector('.card');
    var empty = box.querySelector('.empty');
    $('secLabel').classList.toggle('hidden', !has);
    if (!has && !empty) {
      var e = document.createElement('div');
      e.className = 'empty';
      e.innerHTML = '<span class="dot"></span>Waiting for a new email...';
      box.appendChild(e);
    } else if (has && empty) empty.remove();
  }

  function render(snap) {
    var box = $('results');
    var list = snap.results || [];
    var seen = {};
    list.forEach(function (r) { seen[r.id] = true; });
    Object.keys(cards).forEach(function (id) {
      if (!seen[id]) { cards[id].el.remove(); delete cards[id]; }
    });
    var empty = box.querySelector('.empty');
    if (empty && list.length) empty.remove();
    var firstOfType = {};
    list.forEach(function (r) {
      r.older = !!firstOfType[r.key];
      firstOfType[r.key] = true;
    });
    for (var i = list.length - 1; i >= 0; i--) {
      var r = list[i];
      var c = cards[r.id];
      if (!c) {
        c = makeCard(r);
        c.windowMs = r.expiresAt - r.ts;
        cards[r.id] = c;
        var next = i + 1 < list.length ? cards[list[i + 1].id] : null;
        box.insertBefore(c.el, next ? next.el : null);
      }
      c.ts = r.ts;
      c.expiresAt = r.expiresAt;
      c.el.classList.toggle('old', r.older);
    }
    renderEmpty();
    tick();
  }

  function tick() {
    var now = Date.now() + skew;
    Object.keys(cards).forEach(function (id) {
      var c = cards[id];
      var left = c.expiresAt - now;
      if (left <= 0) {
        c.el.classList.add('leaving');
        setTimeout(function () { if (cards[id] === c) { c.el.remove(); delete cards[id]; renderEmpty(); } }, 400);
        return;
      }
      c.rest.textContent = ' \u00b7 ' + ago(Math.max(0, Math.round((now - c.ts) / 1000))) + ' \u00b7 hides in ' + fmt(left);
      c.fill.style.width = Math.min(100, (left / c.windowMs) * 100) + '%';
    });
  }

  function clearCards() {
    cards = {};
    $('results').innerHTML = '';
    $('secLabel').classList.add('hidden');
  }

  function onSnap(snap) {
    if (snap.now) skew = snap.now - Date.now();
    if (snap.state === 'live') {
      endAt = snap.expiresAt;
      setStatus('live', 'Live, refreshing every ' + snap.refreshSeconds + 's');
      $('checkErr').textContent = '';
      render(snap);
      firstLoad = false;
      if (snap.mailOk === false) setStatus('warn', 'Reconnecting to mailbox...');
      return;
    }
    stopWatching();
    clearCards();
    if (snap.state === 'ended') {
      setStatus('', 'Stopped. Tap Check to resume');
    } else {
      setStatus('', 'Not checking');
      var m = { expired: 'This rental has expired. Contact support to renew.', paused: 'This rental is paused. Contact support.', missing: "We couldn't find an active rental for this email." };
      $('checkErr').textContent = m[snap.state] || 'Something went wrong.';
    }
  }

  function poll() {
    if (!watch) return;
    api('/api/results?watch=' + watch).then(function (j) {
      if (j._status === 401) return location.reload();
      if (j._status === 410) return onSnap({ state: 'ended' });
      if (j.state) onSnap(j);
    }).catch(function () { setStatus('warn', 'Reconnecting...'); });
  }

  function openStream() {
    if (!window.EventSource) return;
    es = new EventSource('/api/stream?watch=' + watch);
    es.onmessage = function (ev) {
      try { onSnap(JSON.parse(ev.data)); } catch (e) { /* ignore */ }
    };
    es.onerror = function () { /* the browser reconnects; polling covers the gap */ };
  }

  $('gateForm').addEventListener('submit', function (e) {
    e.preventDefault();
    $('gateBtn').disabled = true;
    $('gateErr').textContent = '';
    api('/api/login', { body: { password: $('pw').value } }).then(function (j) {
      $('gateBtn').disabled = false;
      if (j.ok) { $('pw').value = ''; show('access'); $('email').focus(); }
      else $('gateErr').textContent = j.error || 'Wrong password.';
    });
  });

  $('checkForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('email').value.trim().toLowerCase();
    if (!email) return;
    $('checkBtn').disabled = true;
    $('checkErr').textContent = '';
    stopWatching();
    clearCards();
    firstLoad = true;
    setStatus('warn', 'Checking...');
    api('/api/watch', { body: { email: email } }).then(function (j) {
      $('checkBtn').disabled = false;
      if (j._status === 401) return location.reload();
      if (!j.watch) {
        setStatus('', 'Not checking');
        $('checkErr').textContent = j.error || 'Something went wrong.';
        return;
      }
      watch = j.watch;
      onSnap(j);
      if (j.state !== 'live') return;
      openStream();
      pollTimer = setInterval(poll, Math.max(2, j.refreshSeconds) * 1000);
      tickTimer = setInterval(function () { tick(); if (endAt && Date.now() + skew > endAt + 1500) poll(); }, 1000);
    }).catch(function () {
      $('checkBtn').disabled = false;
      setStatus('', 'Not checking');
      $('checkErr').textContent = 'Connection problem. Try again.';
    });
  });

  function init() {
    var minSplash = new Promise(function (r) { setTimeout(r, 900); });
    Promise.all([api('/api/public'), api('/api/session'), minSplash]).then(function (r) {
      applyPublic(r[0]);
      show(r[1].ok ? 'access' : 'gate');
      $('splash').classList.add('out');
      setTimeout(function () { $('splash').remove(); }, 500);
      if (r[1].ok) $('email').focus(); else $('pw').focus();
    }).catch(function () {
      $('splash').classList.add('out');
      show('gate');
    });
  }
  init();
})();
