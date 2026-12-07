/* CLERC Guide: the browser widget for the CLERC Center corpus.
   The answer service is the clerc-advisor API on the Jetson funnel. Everything
   the model says arrives as plain text plus passage numbers; the citations are
   rebuilt here from the chunk records the server returns, so no page number on
   screen ever comes from the model itself. */
(function () {
  'use strict';

  var API = 'https://jetson.tail155e26.ts.net/clerc';
  var TIMEOUT_MS = 120000;
  var DOCS_MAP_URL = 'assets/docs-map.json';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var signon = $('#signon');
  var transcript = $('#chatTranscript');
  var input = $('#chatInput');
  var sendBtn = $('#sendBtn');
  var statusEl = $('#status');
  var snInput = $('#snInput');

  var screenName = 'VisitingEducator';
  var busy = false;
  var docsMap = null;
  var docsMapFailed = false;
  var lastAnswerText = '';

  /* ---------- small helpers ---------- */

  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  function tickClock() {
    var d = new Date();
    var h = d.getHours();
    var m = d.getMinutes();
    var ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12; if (h === 0) { h = 12; }
    $('#clock').textContent = h + ':' + (m < 10 ? '0' + m : m) + ' ' + ap;
  }
  tickClock(); setInterval(tickClock, 20000);

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) { n.className = cls; }
    if (text != null) { n.textContent = text; }
    return n;
  }

  function scrollBottom() { transcript.scrollTop = transcript.scrollHeight; }

  function setStatus(msg) { statusEl.textContent = msg || ''; }

  function loadDocsMap() {
    if (docsMap) { return Promise.resolve(docsMap); }
    if (docsMapFailed) { return Promise.resolve(null); }
    return fetch(DOCS_MAP_URL).then(function (r) {
      if (!r.ok) { throw new Error('docs map ' + r.status); }
      return r.json();
    }).then(function (m) { docsMap = m; return m; }).catch(function () {
      docsMapFailed = true; return null;
    });
  }

  function docHref(notePath) {
    var m = docsMap;
    if (!m || !notePath) { return null; }
    return m[notePath] || null;
  }

  function pdfHref(url, page) {
    if (!url || !page) { return url || null; }
    var clean = url.split('#')[0];
    return clean + '#page=' + page;
  }

  /* ---------- rendering ---------- */

  /* Passage markers like [3] become small links to the citation they name.
     Built as nodes, never by string splicing into innerHTML: the answer body is
     model output and must not be able to introduce markup. */
  function appendInline(node, text, cites) {
    var re = /\[(\d{1,2})\]/g;
    var last = 0, m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) { node.appendChild(document.createTextNode(text.slice(last, m.index))); }
      var n = parseInt(m[1], 10);
      var c = cites && cites[n - 1];
      if (c && c._href) {
        var a = el('a', 'marker', '[' + n + ']');
        a.href = c._href;
        a.title = c.title + (c.page ? ', page ' + c.page : '');
        node.appendChild(a);
      } else {
        /* The service returns only the citations the answer actually used, so a
           marker can name a passage number that is not in that filtered list.
           Show it as a plain mark rather than guessing which document it meant. */
        var sup = el('sup', 'marker', '[' + n + ']');
        node.appendChild(sup);
      }
      last = m.index + m[0].length;
    }
    if (last < text.length) { node.appendChild(document.createTextNode(text.slice(last))); }
  }

  function renderAnswerBody(container, text, cites) {
    var lines = String(text || '').split('\n');
    var list = null;
    var para = null;

    function flushPara() { para = null; }
    function flushList() { list = null; }

    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, '');
      if (!line.trim()) { flushPara(); flushList(); return; }
      var bullet = line.match(/^\s*(?:[-*\u2022]|\d+[.)])\s+(.*)$/);
      if (bullet) {
        flushPara();
        if (!list) { list = el('ul'); container.appendChild(list); }
        var li = el('li');
        appendInline(li, bullet[1], cites);
        list.appendChild(li);
        return;
      }
      flushList();
      if (!para) { para = el('p'); container.appendChild(para); }
      else { para.appendChild(document.createTextNode(' ')); }
      appendInline(para, line.trim(), cites);
    });
  }

  function renderCitations(block, cites) {
    if (!cites || !cites.length) { return; }
    var wrap = el('div', 'cites');
    wrap.appendChild(el('span', 'cite-head', cites.length === 1 ? 'Cited from the corpus:' : 'Cited from the corpus (' + cites.length + ' documents):'));
    var ul = el('ul');
    cites.forEach(function (c) {
      var li = el('li');
      var label = c.title || c.note_path || 'Untitled document';
      if (c._href) {
        var a = el('a', null, label);
        a.href = c._href;
        li.appendChild(a);
      } else {
        li.appendChild(el('span', null, label));
      }
      if (c.page) { li.appendChild(el('span', 'pg', ' p. ' + c.page)); }
      if (c._pdf) {
        li.appendChild(document.createTextNode(' '));
        var p = el('a', 'pdf', 'PDF');
        p.href = c._pdf;
        p.target = '_blank';
        p.rel = 'noopener';
        li.appendChild(p);
      }
      ul.appendChild(li);
    });
    wrap.appendChild(ul);
    block.appendChild(wrap);
  }

  function addLine(who, cls) {
    var line = el('div', 'mline');
    line.appendChild(el('span', 'who ' + cls, who + ':'));
    line.appendChild(document.createTextNode(' '));
    transcript.appendChild(line);
    scrollBottom();
    return line;
  }

  function userLine(text) {
    var line = addLine(screenName, 'who-you');
    line.appendChild(document.createTextNode(text));
    scrollBottom();
  }

  function systemLine(text) {
    var line = el('div', 'mline');
    line.appendChild(el('span', 'sys', text));
    transcript.appendChild(line);
    scrollBottom();
  }

  function advisorPreamble() {
    var line = addLine('CLERC Guide', 'who-adv');
    return line;
  }

  /* ---------- the ask ---------- */

  function ask(question) {
    question = (question || '').trim();
    if (!question || busy) { return; }
    setStatus('');
    userLine(question);
    input.textContent = '';
    busy = true;
    sendBtn.disabled = true;
    setStatus('Searching the corpus...');

    var line = advisorPreamble();
    var body = el('span', 'answer');
    body.appendChild(el('span', 'sys', 'searching the 306 documents and their cited pages...'));
    line.appendChild(body);

    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS);

    Promise.all([
      fetch(API + '/public/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: question }),
        signal: ctrl.signal
      }).then(function (r) {
        return r.json().then(function (data) {
          return { ok: r.ok, status: r.status, data: data };
        });
      }),
      loadDocsMap()
    ]).then(function (res) {
      clearTimeout(timer);
      var r = res[0];
      var data = r.data || {};

      body.textContent = '';

      if (!r.ok) {
        var why = data.detail || data.error || ('the answer service returned ' + r.status);
        body.appendChild(el('p', 'decline', 'The corpus could not be searched just now (' + why + '). This is not an answer; try again in a moment.'));
        setStatus('The answer service is not responding.');
        return;
      }

      var cites = (data.citations || []).map(function (c) {
        c._href = docHref(c.note_path);
        c._pdf = pdfHref(c.source_url, c.page);
        return c;
      });

      if (data.declined || data.confidence === 'none' && !data.answer) {
        body.appendChild(el('p', 'decline', data.answer || 'The corpus does not answer that question.'));
        var closest = data.closest_detail || [];
        if (closest.length) {
          var box = el('div', 'closest');
          box.appendChild(el('span', 'sys', 'Closest documents in the corpus:'));
          var ul = el('ul');
          closest.slice(0, 5).forEach(function (d) {
            var li = el('li');
            var href = docHref(d.note_path);
            var label = d.title || d.note_path;
            if (href) { var a = el('a', null, label); a.href = href; li.appendChild(a); }
            else { li.appendChild(document.createTextNode(label)); }
            ul.appendChild(li);
          });
          box.appendChild(ul);
          body.appendChild(box);
        }
        setStatus('Answered by declining: the corpus does not cover it.');
        return;
      }

      var answer = (data.answer || '').trim();
      if (!answer) {
        body.appendChild(el('p', 'decline', 'The service returned no answer text. Treat that as no answer, not as a blank one.'));
        setStatus('Empty answer from the service.');
        return;
      }

      lastAnswerText = answer;
      renderAnswerBody(body, answer, cites);
      renderCitations(body, cites);

      if (data.confidence === 'low') {
        body.appendChild(el('p', 'sys', 'Low confidence: the retrieved passages were a loose match. Check the cited pages before relying on this.'));
      }
      setStatus(cites.length
        ? 'Answered from ' + cites.length + ' cited ' + (cites.length === 1 ? 'document' : 'documents') + '.'
        : 'Answered without a citation. Treat that as unverified.');
    }).catch(function (err) {
      clearTimeout(timer);
      body.textContent = '';
      var msg = err && err.name === 'AbortError'
        ? 'The corpus did not answer within two minutes.'
        : 'The answer service could not be reached.';
      body.appendChild(el('p', 'decline', msg + ' Nothing is being faked here: this window does not carry canned answers.'));
      setStatus(msg);
    }).then(function () {
      busy = false;
      sendBtn.disabled = false;
      input.focus();
      scrollBottom();
    });
  }

  /* ---------- interactions ---------- */

  function signOn() {
    var name = (snInput.value || '').replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 16);
    screenName = name || 'VisitingEducator';
    try { localStorage.setItem('clerc.screenName', screenName); } catch (e) {}
    signon.style.display = 'none';
    input.focus();
  }

  $('#signOnBtn').addEventListener('click', signOn);
  snInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); signOn(); } });

  sendBtn.addEventListener('click', function () { ask(input.textContent); });

  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      ask(input.textContent);
    }
  });

  $$('.chip').forEach(function (chip) {
    chip.addEventListener('click', function () { ask(chip.textContent); });
  });

  $('#btnClear').addEventListener('click', function () {
    transcript.textContent = '';
    systemLine('Conversation cleared.');
    setStatus('');
    toast('Conversation cleared');
  });

  $('#btnCopy').addEventListener('click', function () {
    var text = transcript.innerText.replace(/\n{3,}/g, '\n\n').trim();
    if (!text) { toast('Nothing to copy yet'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('Conversation copied'); },
        function () { toast('Copy is blocked in this browser'); });
    } else { toast('Copy is blocked in this browser'); }
  });

  /* window buttons: minimize hides the window, maximize widens, close signs off */
  $('#winMin').addEventListener('click', function () {
    var w = $('#imwin');
    var hidden = w.style.display === 'none';
    w.style.display = hidden ? '' : 'none';
    $('#taskIM').classList.toggle('active', hidden);
  });
  $('#winMax').addEventListener('click', function () {
    var w = $('#imwin');
    w.style.maxWidth = w.style.maxWidth === 'none' ? '720px' : 'none';
  });
  $('#winClose').addEventListener('click', function () { signOff(); });

  $('#taskIM').addEventListener('click', function () {
    var w = $('#imwin');
    w.style.display = '';
    $('#taskIM').classList.add('active');
    input.focus();
  });

  function signOff() {
    $('#imwin').style.display = 'none';
    $('#startmenu').classList.remove('open');
    $('#startBtn').setAttribute('aria-expanded', 'false');
    signon.style.display = 'flex';
    snInput.focus();
  }

  var startBtn = $('#startBtn');
  startBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    var menu = $('#startmenu');
    var open = menu.classList.toggle('open');
    startBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('click', function (e) {
    var menu = $('#startmenu');
    if (!menu.classList.contains('open')) { return; }
    if (menu.contains(e.target) || startBtn.contains(e.target)) { return; }
    menu.classList.remove('open');
    startBtn.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      $('#startmenu').classList.remove('open');
      startBtn.setAttribute('aria-expanded', 'false');
    }
  });

  $$('#startmenu button').forEach(function (b) {
    b.addEventListener('click', function () {
      var act = b.getAttribute('data-act');
      $('#startmenu').classList.remove('open');
      startBtn.setAttribute('aria-expanded', 'false');
      if (act === 'ask') { $('#imwin').style.display = ''; input.focus(); }
      if (act === 'browse') { window.location.href = 'guide/index.html'; }
      if (act === 'signoff') { signOff(); }
      if (act === 'about') {
        setStatus('306 CLERC Center documents, 3,169 pages, indexed into 2,356 passages. Answers are retrieved from them and cited to the page.');
        toast('306 documents, 3,169 pages');
      }
    });
  });

  /* ---------- init ---------- */
  try {
    var saved = localStorage.getItem('clerc.screenName');
    if (saved) { snInput.value = saved; }
  } catch (e) {}
  snInput.focus();
  loadDocsMap();
})();
