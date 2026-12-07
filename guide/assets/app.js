(function () {
  "use strict";
  var script = document.currentScript;
  var ROOT = new URL("../", script.src).href;
  var API = (window.CLERC_API || "").replace(/\/$/, "");

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function pdfHref(c) {
    return c.source_url + (c.source_url.indexOf("#") === -1 ? "#page=" + c.page : "");
  }

  // ---------------- search ----------------
  var input = document.getElementById("site-search");
  var resultsBox = document.getElementById("search-results");
  var form = document.getElementById("search-form");
  var docs = null;
  var active = -1;

  function loadDocs() {
    if (docs) return Promise.resolve(docs);
    return fetch(ROOT + "assets/search-index.json")
      .then(function (r) { return r.json(); })
      .then(function (d) { docs = d; return d; });
  }

  function score(d, terms) {
    var hay = (d.t + " " + d.c + " " + d.p + " " + d.d + " " + d.s).toLowerCase();
    var s = 0;
    for (var i = 0; i < terms.length; i++) {
      if (hay.indexOf(terms[i]) === -1) return -1;
      if (d.t.toLowerCase().indexOf(terms[i]) === 0) s += 5;
      else if (d.t.toLowerCase().indexOf(terms[i]) !== -1) s += 3;
      else if (d.c.toLowerCase().indexOf(terms[i]) !== -1) s += 2;
      else s += 1;
    }
    return s;
  }

  function closeResults() {
    resultsBox.hidden = true;
    active = -1;
  }

  function openFirst() {
    var a = resultsBox.querySelector("a");
    if (a) window.location.href = a.href;
  }

  function renderResults(q) {
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) { closeResults(); return; }
    var hits = docs.map(function (d) { return [score(d, terms), d]; })
      .filter(function (x) { return x[0] >= 0; })
      .sort(function (a, b) { return b[0] - a[0] || a[1].t.localeCompare(b[1].t); })
      .slice(0, 8);
    if (!hits.length) {
      resultsBox.innerHTML = '<p class="search-empty">No document title matches. Try the <a href="' + ROOT + 'browse/all/index.html">category list</a>.</p>';
    } else {
      resultsBox.innerHTML = "<ul>" + hits.map(function (h) {
        var d = h[1];
        return '<li><a href="' + ROOT + 'doc/' + d.k + '/">' + esc(d.t) +
          '<span class="sr-meta">' + esc(d.p) + " / " + esc(d.c) + " · " + esc(d.d) +
          (d.x ? " · partial extraction" : "") + "</span></a></li>";
      }).join("") + "</ul>";
    }
    resultsBox.hidden = false;
    active = -1;
    var st = document.getElementById("search-status");
    if (st) st.textContent = hits.length ? hits.length + " document results" : "No document results";
  }

  if (input && resultsBox) {
    input.addEventListener("focus", function () { loadDocs().then(function () { if (input.value.trim()) renderResults(input.value); }); });
    input.addEventListener("input", function () {
      loadDocs().then(function () { renderResults(input.value); });
    });
    input.addEventListener("keydown", function (e) {
      var links = Array.prototype.slice.call(resultsBox.querySelectorAll("a"));
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!links.length) return;
        e.preventDefault();
        active = e.key === "ArrowDown" ? Math.min(active + 1, links.length - 1) : Math.max(active - 1, 0);
        links.forEach(function (a, i) { a.setAttribute("aria-selected", i === active ? "true" : "false"); });
        links[active].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        if (active >= 0 && links[active]) { e.preventDefault(); window.location.href = links[active].href; }
        else if (links.length) { e.preventDefault(); openFirst(); }
      } else if (e.key === "Escape") {
        closeResults(); input.blur();
      }
    });
    document.addEventListener("click", function (e) {
      if (!form.contains(e.target)) closeResults();
    });
    document.addEventListener("keydown", function (e) {
      var tag = (e.target.tagName || "").toLowerCase();
      var typing = tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable;
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        input.focus();
        input.select();
      }
    });
  }

  // ---------------- chat ----------------
  var dialog = document.getElementById("chat-dialog");
  var chatForm = document.getElementById("chat-form");
  var qEl = document.getElementById("chat-question");
  var statusEl = document.getElementById("chat-status");
  var answerEl = document.getElementById("chat-answer");
  var submitEl = document.getElementById("chat-submit");
  var lastOpeners = [];

  function openChat(question) {
    if (!dialog) return;
    lastOpeners.push(document.activeElement);
    if (question) qEl.value = question;
    if (!dialog.open) dialog.showModal();
    window.setTimeout(function () { qEl.focus(); qEl.setSelectionRange(qEl.value.length, qEl.value.length); }, 30);
  }
  function closeChat() { if (dialog && dialog.open) dialog.close(); }

  document.querySelectorAll("[data-open-chat]").forEach(function (b) {
    b.addEventListener("click", function () { openChat(""); });
  });
  document.querySelectorAll("[data-close-chat]").forEach(function (b) {
    b.addEventListener("click", closeChat);
  });
  if (dialog) {
    dialog.addEventListener("click", function (e) { if (e.target === dialog) closeChat(); });
    dialog.addEventListener("close", function () {
      var prev = lastOpeners.pop();
      if (prev && prev.focus) prev.focus();
    });
  }
  document.querySelectorAll(".sample").forEach(function (b) {
    b.addEventListener("click", function () {
      openChat(b.getAttribute("data-q") || "");
      window.setTimeout(function () { if (chatForm) chatForm.requestSubmit(); }, 80);
    });
  });

  chatForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var q = qEl.value.trim();
    if (q.length < 3) { statusEl.textContent = "Type a question first."; qEl.focus(); return; }
    if (!API) { statusEl.textContent = "The answer service is not configured; browse still works."; return; }
    submitEl.disabled = true;
    answerEl.innerHTML = "";
    statusEl.innerHTML = '<span class="spinner" aria-hidden="true"></span>Searching the CLERC documents…';
    fetch(API + "/public/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: q })
    }).then(function (r) {
      return r.json().then(function (body) {
        if (!r.ok) throw new Error(body.detail || ("HTTP " + r.status));
        return body;
      });
    }).then(function (data) {
      renderAnswer(data);
      statusEl.textContent = data.declined ? "No grounded answer in this corpus." : "Answer ready.";
    }).catch(function (err) {
      statusEl.textContent = "The answer service could not be reached. Browse still works.";
      answerEl.innerHTML = '<p class="notice notice-warn">The retrieval service at the Jetson did not respond. ' +
        'You can still browse every document. <button type="button" class="btn btn-quiet" id="retry">Try again</button></p>';
      var r = document.getElementById("retry");
      if (r) r.addEventListener("click", function () { chatForm.requestSubmit(); });
    }).then(function () {
      submitEl.disabled = false;
    });
  });
  qEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); chatForm.requestSubmit(); }
  });

  function citeLinks(text, n) {
    return text.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, function (all, nums) {
      return nums.split(",").map(function (x) {
        var i = parseInt(x, 10);
        if (i < 1 || i > n) return "";
        return '<a class="cite-ref" href="#cite-' + i + '" aria-label="Citation ' + i + '">[' + i + "]</a>";
      }).join("");
    });
  }

  function renderAnswer(d) {
    var n = (d.citations || []).length;
    var parts = [];
    var conf = d.confidence || "none";
    var confLabel = { high: "High confidence", low: "Low confidence", none: "No grounded answer" }[conf] || conf;
    parts.push('<p class="answer-text"><span class="confidence conf-' + esc(conf) + '">' + esc(confLabel) + "</span></p>");
    var answer = esc(d.answer || "").replace(/\n\n+/g, "</p><p>").replace(/\n/g, "<br>");
    parts.push('<div class="answer-text' + (d.declined ? " decline" : "") + '"><p>' + citeLinks(answer, n) + "</p></div>");
    if (d.citations && d.citations.length) {
      parts.push('<ol class="citations">' + d.citations.map(function (c, i) {
        var partial = c.extraction_status && c.extraction_status !== "ok"
          ? ' <span class="badge badge-warn">partial extraction</span>' : "";
        return '<li id="cite-' + (i + 1) + '"><a href="' + esc(pdfHref(c)) + '" target="_blank" rel="noopener">' +
          esc(c.title) + ", p. " + c.page + "</a>" + partial +
          '<span class="cite-meta">' + esc(c.program || "") + " / " + esc(c.note_path) + "</span></li>";
      }).join("") + "</ol>");
    }
    if (d.declined && d.closest_detail && d.closest_detail.length) {
      parts.push('<div class="closest"><h3>Closest documents</h3><ul>' + d.closest_detail.map(function (c) {
        var link = ROOT + "doc/" + encodeURIComponent("") + ""; // replaced below by note lookup
        return '<li><strong>' + esc(c.title) + "</strong>: " + esc(c.reason) + "</li>";
      }).join("") + "</ul></div>");
    }
    answerEl.innerHTML = parts.join("");
    // closest docs need note keys; map through the loaded search index
    if (d.declined && d.closest_detail && d.closest_detail.length) {
      loadDocs().then(function (all) {
        var byPath = {};
        all.forEach(function (x) { byPath[x.k] = x; });
        var lis = answerEl.querySelectorAll(".closest li");
        d.closest_detail.forEach(function (c, i) {
          var doc = all.filter(function (x) { return x.t === c.title; })[0];
          if (doc && lis[i]) {
            lis[i].innerHTML = '<a href="' + ROOT + "doc/" + doc.k + '/">' + esc(c.title) + "</a>: " + esc(c.reason);
          }
        });
      });
    }
  }

  // ---------------- Obsidian links (local only) ----------------
  (function () {
    var local = location.protocol === "file:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
    document.querySelectorAll(".obsidian-link").forEach(function (a) {
      if (!local) {
        a.style.display = "none";
        if (a.nextElementSibling) a.nextElementSibling.style.display = "none";
        return;
      }
      var note = a.getAttribute("data-note") || "";
      a.href = "obsidian://open?vault=vault-clerc&file=" + encodeURIComponent(note.replace(/\.md$/, ""));
    });
  })();
})();
