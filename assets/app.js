// CelebsMap front-end: relative times, rumor filter, search, ratings. No third-party code.
(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var mem = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };

  // Relative times
  $$("time[data-rel]").forEach(function (t) {
    var m = (Date.now() - new Date(t.getAttribute("datetime"))) / 60000;
    if (!(m >= 0) || m > 60 * 24 * 6) return;
    t.textContent = m < 60 ? Math.max(1, Math.round(m)) + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + (Math.round(m / 1440) === 1 ? " day ago" : " days ago");
  });

  // Rumor filter
  $$(".tabs").forEach(function (tabs) {
    var scope = tabs.closest("section") || document;
    tabs.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-tab]"); if (!b) return;
      $$("button", tabs).forEach(function (x) { x.setAttribute("aria-pressed", x === b); });
      var cat = b.getAttribute("data-tab"), shown = 0;
      $$(".rumor", scope).forEach(function (r) { var ok = cat === "All" || r.getAttribute("data-cat") === cat; r.hidden = !ok; if (ok) shown++; });
      var empty = $("[data-empty]", scope); if (empty) empty.hidden = shown > 0;
    });
  });

  // Search
  var q = $("#q"), res = $("#qres"), list = null;
  if (q) {
    var load = function () { if (list) return Promise.resolve(list); return fetch("/data/search.json").then(function (r) { return r.json(); }).then(function (d) { list = d; return d; }); };
    var show = function () {
      var v = q.value.trim().toLowerCase(); if (v.length < 2) { res.hidden = true; return; }
      load().then(function (d) {
        var hits = d.filter(function (x) { return x[0].toLowerCase().indexOf(v) >= 0; }).sort(function (a, b) { return a[0].toLowerCase().indexOf(v) - b[0].toLowerCase().indexOf(v); }).slice(0, 8);
        res.innerHTML = hits.length ? hits.map(function (x) { return '<a href="/star/' + x[1] + '/"><span>' + esc(x[0]) + "</span><small>" + esc(x[2]) + "</small></a>"; }).join("") : '<a href="/rankings/"><span>No match. See the ranking</span></a>';
        res.hidden = false;
      }).catch(function () {});
    };
    q.addEventListener("input", show); q.addEventListener("focus", show);
    q.addEventListener("keydown", function (e) { if (e.key === "Enter") { var a = $("a", res); if (a && !res.hidden) location.href = a.href; } if (e.key === "Escape") res.hidden = true; });
    document.addEventListener("click", function (e) { if (!e.target.closest(".search")) res.hidden = true; });
  }

  // Live news: pages are rebuilt on a schedule, but headlines come fresh from /api/news every two minutes.
  var COL = { Film: "#6C8CFF", Music: "#FF8A3C", Sport: "#3CCB8E", Media: "#C77DFF" }, ST = { Unconfirmed: "s-un", Confirmed: "s-ok", Denied: "s-no" };
  var rel = function (d) { var m = (Date.now() - new Date(d)) / 60000; return m < 60 ? Math.max(1, Math.round(m)) + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + (Math.round(m / 1440) === 1 ? " day ago" : " days ago"); };
  var faceHtml = function (f, cls) { return f[3] ? '<span class="face ' + cls + '"><img src="' + esc(cls === "sm" ? f[4] || f[3] : f[3]) + '" alt="' + esc(f[0]) + '" loading="lazy"></span>' : '<span class="face mono ' + cls + '" style="background:' + COL[f[1]] + '" aria-hidden="true">' + esc(f[2]) + "</span>"; };
  var link = function (it, cls) { return '<a class="' + cls + '" href="' + esc(it.u) + '" target="_blank" rel="noopener nofollow">' + esc(it.t) + "</a>"; };
  var chipsHtml = function (it, F) { return it.p.filter(function (s) { return F[s]; }).slice(0, 3).map(function (s) { return '<a class="chip" href="/star/' + s + '/">' + esc(F[s][0]) + "</a>"; }).join(""); };
  var newsRow = function (it, F) { var c = chipsHtml(it, F); return '<li class="nrow">' + link(it, "nt") + '<span class="meta">' + esc(it.s) + " · " + rel(it.d) + "</span>" + (c ? '<span class="chips">' + c + "</span>" : "") + "</li>"; };
  var rumorCard = function (it, F) { var c = chipsHtml(it, F); return '<article class="rumor" data-cat="' + it.r.cat + '"><div class="rtop"><span class="rcat">' + it.r.cat + '</span><span class="status ' + ST[it.r.status] + '">' + it.r.status + "</span></div>" + link(it, "rt") + '<div class="meta">Reported by ' + esc(it.s) + " · " + rel(it.d) + "</div>" + (c ? '<div class="chips">' + c + "</div>" : "") + "</article>"; };
  var applyTab = function (scope) { var b = $('.tabs button[aria-pressed="true"]', scope); if (b && b.getAttribute("data-tab") !== "All") b.click(); };
  var homeLead = $("#live-lead"), person = $("[data-live-person]");
  var refresh = function () {
    fetch("/api/news" + (person ? "?p=" + person.getAttribute("data-live-person") : "")).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      var items = d.items || [], F = d.faces || {}; if (!items.length) return;
      if (homeLead) {
        var hn = items.filter(function (i) { return i.p.some(function (s) { return F[s]; }) || !/^(ESPN|BBC Sport)$/.test(i.s); });
        var lead = hn.filter(function (i) { return i.p.some(function (s) { return F[s]; }); })[0] || hn[0], ls = lead.p.filter(function (s) { return F[s]; })[0];
        homeLead.innerHTML = '<div class="lead">' + (ls ? '<a href="/star/' + ls + '/" class="leadface">' + faceHtml(F[ls], "xl") + "</a>" : "") + '<div><div class="meta">' + esc(lead.s) + " · " + rel(lead.d) + '</div><h2 class="leadh">' + link(lead, "") + '</h2><div class="chips">' + chipsHtml(lead, F) + "</div></div></div>";
        var rest = hn.filter(function (i) { return i !== lead; }).slice(0, 30).map(function (i) { return newsRow(i, F); }), ll = $("#live-list"), open = !!$(".morewrap:not([hidden])", ll);
        ll.innerHTML = rest.slice(0, 10).join("") + (rest.length > 10 ? '<div class="morewrap"' + (open ? "" : " hidden") + ">" + rest.slice(10).join("") + '</div><button type="button" class="morebtn" data-more aria-expanded="' + open + '">' + (open ? "Show less" : "Show more") + "</button>" : "");
        var since = Date.now() - 48 * 36e5, cnt = {};
        items.forEach(function (i) { if (new Date(i.d) > since) i.p.forEach(function (s) { if (F[s]) (cnt[s] = cnt[s] || []).push(i); }); });
        var top = Object.keys(cnt).sort(function (a, b) { return cnt[b].length - cnt[a].length; }).slice(0, 6), basket = $("#live-basket");
        if (top.length >= 3 && basket) {
          basket.innerHTML = top.map(function (s) { var n = cnt[s].length; return '<a class="brow" href="/star/' + s + '/">' + faceHtml(F[s], "sm") + '<span class="who"><b>' + esc(F[s][0]) + "</b><small>" + esc(cnt[s][0].t) + '</small></span><span class="count">' + n + (n === 1 ? " story" : " stories") + "</span></a>"; }).join("");
          if (basket.hasAttribute("data-fallback")) { basket.removeAttribute("data-fallback"); var a = basket.closest("aside"); $(".kicker", a).textContent = "In the headlines now"; $(".hint", a).textContent = "People with the most news in the last 48 hours."; }
        }
        var hot = Date.now() - 6 * 36e5, c6 = {}, nowEl = $("#live-now");
        items.forEach(function (i) { if (new Date(i.d) > hot) i.p.forEach(function (s) { if (F[s]) c6[s] = (c6[s] || 0) + 1; }); });
        var h = Object.keys(c6).sort(function (a, b) { return c6[b] - c6[a]; })[0];
        if (nowEl && h && c6[h] >= 3) { nowEl.href = "/star/" + h + "/"; nowEl.lastElementChild.textContent = F[h][0] + " is in " + c6[h] + " new stories in the last 6 hours."; }
        var rum = items.filter(function (i) { return i.r; }), grid = $("#live-rumors");
        if (rum.length && grid) { grid.innerHTML = rum.slice(0, 8).map(function (i) { return rumorCard(i, F); }).join(""); var em = $("[data-empty]", grid.parentNode); if (em) em.hidden = true; applyTab(grid.closest("section")); }
      }
      if (person) {
        var nn = items.filter(function (i) { return !i.r; }).slice(0, 8), rr = items.filter(function (i) { return i.r; }).slice(0, 6), pr = $("[data-live-prumors]");
        if (nn.length) person.innerHTML = "<h2>Latest news</h2><ul class=\"nlist\">" + nn.map(function (i) { return newsRow(i, F); }).join("") + "</ul>";
        if (rr.length && pr) pr.innerHTML = "<h2>Rumors and reports</h2><div class=\"rgrid one\">" + rr.map(function (i) { return rumorCard(i, F); }).join("") + "</div>";
      }
    }).catch(function () {});
  };
  if (homeLead || person) { refresh(); setInterval(function () { if (!document.hidden) refresh(); }, 120000); }

  // Why is this person in the news: fresh headlines for this one profile.
  var whyBox = $("[data-why]");
  if (whyBox) {
    fetch("/api/why?p=" + whyBox.getAttribute("data-why")).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      if (!d.items || !d.items.length) return;
      $("[data-why-list]", whyBox).innerHTML = d.items.map(function (it) { return '<li class="nrow">' + link(it, "nt") + '<span class="meta">' + esc(it.s) + " · " + rel(it.d) + "</span></li>"; }).join("");
      var h = $(".hint", whyBox); if (/No clear headline yet/.test(h.textContent)) h.textContent = h.textContent.replace(/No clear headline yet.*/, "These are the latest headlines behind it.");
      whyBox.hidden = false;
    }).catch(function () {});
  }

  // Show more / show less
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-more]"); if (!b) return;
    var w = b.previousElementSibling; if (!w || !w.classList.contains("morewrap")) return;
    w.hidden = !w.hidden; b.setAttribute("aria-expanded", !w.hidden); b.textContent = w.hidden ? "Show more" : "Show less";
  });

  // Higher or lower game
  var game = $("#game");
  if (game) {
    fetch("/data/game.json").then(function (r) { return r.json(); }).then(function (G) {
      if (!G || G.length < 12) return;
      game.hidden = false;
      var A = $("[data-a]", game), B = $("[data-b]", game), msg = $("[data-gmsg]", game), sEl = $("[data-streak]", game), bEl = $("[data-best]", game);
      var streak = 0, best = +mem.get("hl-best") || 0, a, b, lock = false; bEl.textContent = best;
      var fmt = function (n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : Math.round(n / 1e3) + "k"; };
      var pick = function (not) { var x; do { x = G[Math.floor(Math.random() * G.length)]; } while (x === not || (not && x[2] === not[2])); return x; };
      var card = function (el, p, show) {
        var f = p[3] ? '<span class="face"><img src="' + esc(p[3]) + '" alt="' + esc(p[0]) + '"></span>' : '<span class="face mono" style="background:' + COL[p[4]] + '" aria-hidden="true">' + esc(p[5]) + "</span>";
        el.innerHTML = f + '<div class="ginfo"><b>' + esc(p[0]) + "</b><small>" + esc(p[6]) + "</small>" + (show ? '<span class="gval">' + fmt(p[2]) + " searches</span>" : '<div class="gbtns"><button type="button" data-g="hi">Higher</button><button type="button" data-g="lo">Lower</button></div>') + "</div>";
      };
      var round = function () { b = pick(a); card(A, a, true); card(B, b, false); lock = false; };
      a = pick(null); round();
      game.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-g]"); if (!btn || lock) return; lock = true;
        var right = (btn.getAttribute("data-g") === "hi") === (b[2] > a[2]);
        card(B, b, true);
        if (right) { streak++; if (streak > best) { best = streak; mem.set("hl-best", best); } msg.className = "gmsg good"; msg.textContent = "Correct. " + b[0] + " had " + fmt(b[2]) + "."; }
        else { msg.className = "gmsg bad"; msg.textContent = "Not this time. " + b[0] + " had " + fmt(b[2]) + ". Streak ended at " + streak + "."; streak = 0; }
        sEl.textContent = streak; bEl.textContent = best;
        setTimeout(function () { a = right ? b : pick(null); round(); }, 1700);
      });
    }).catch(function () {});
  }

  // Quick ratings on the homepage
  $$(".qrate").forEach(function (q) {
    var id = q.getAttribute("data-id"), m = $("[data-msg]", q.parentNode), stars = $$("[data-star]", q);
    var paint = function (v) { stars.forEach(function (s) { s.classList.toggle("on", +s.getAttribute("data-star") <= v); }); };
    var mine = +mem.get("r:" + id) || 0; if (mine) { paint(mine); m.textContent = "You rated " + mine + " / 5"; }
    q.addEventListener("click", function (e) {
      var b = e.target.closest("[data-star]"); if (!b) return; var v = +b.getAttribute("data-star"); paint(v); m.textContent = "Saving…";
      fetch("/api/rate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: id, stars: v }) }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, status: r.status, d: d }; }); }).then(function (x) {
        if (x.ok) { mem.set("r:" + id, v); mine = v; m.textContent = "You rated " + v + " / 5 · avg " + x.d.avg.toFixed(1); }
        else if (x.status === 409) { paint(mine); m.textContent = "Already rated this month"; }
        else { paint(mine); m.textContent = "Could not save"; }
      }).catch(function () { paint(mine); m.textContent = "Could not save"; });
    });
  });

  // Ratings
  var box = $(".rate");
  if (box) {
    var id = box.getAttribute("data-id"), avg = $("[data-avg]", box), n = $("[data-n]", box), msg = $("[data-msg]", box), stars = $$("[data-star]", box);
    var paint = function (v) { stars.forEach(function (s) { s.classList.toggle("on", +s.getAttribute("data-star") <= v); s.setAttribute("aria-pressed", +s.getAttribute("data-star") <= v); }); };
    var fill = function (d) { if (d && d.n) { avg.textContent = d.avg.toFixed(1); n.textContent = d.n + (d.n === 1 ? " rating this month" : " ratings this month"); } };
    var mine = +mem.get("r:" + id) || 0; if (mine) { paint(mine); msg.textContent = "Your rating: " + mine + " / 5"; }
    fetch("/api/rate?id=" + id).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(fill).catch(function () { n.textContent = "Ratings open soon"; });
    box.addEventListener("click", function (e) {
      var b = e.target.closest("[data-star]"); if (!b) return;
      var v = +b.getAttribute("data-star"); paint(v); msg.textContent = "Saving…";
      fetch("/api/rate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: id, stars: v }) })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, status: r.status, d: d }; }); })
        .then(function (x) {
          if (x.ok) { mem.set("r:" + id, v); msg.textContent = "Your rating: " + v + " / 5"; fill(x.d); }
          else if (x.status === 409) { paint(mine); msg.textContent = "You already rated this month"; fill(x.d); }
          else { paint(mine); msg.textContent = "Could not save the rating"; }
        }).catch(function () { paint(mine); msg.textContent = "Ratings open soon"; });
    });
  }

  // Star of the month: decided by fan ratings only (living people, at least five ratings).
  var fan = $("#fanstar");
  if (fan) {
    fetch("/api/rate?top=50").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      var names = JSON.parse(fan.getAttribute("data-names")), w = (d.top || []).filter(function (x) { return names[x.id] && x.n >= 5; })[0];
      if (!w) return;
      var p = names[w.id], colors = { Film: "#6C8CFF", Music: "#FF8A3C", Sport: "#3CCB8E", Media: "#C77DFF" };
      var face = p[4] ? '<span class="face"><img src="' + esc(p[4]) + '" alt="' + esc(p[0]) + '"></span>' : '<span class="face mono" style="background:' + colors[p[2]] + '" aria-hidden="true">' + esc(p[3]) + "</span>";
      fan.innerHTML = '<a class="fan" href="/star/' + p[1] + '/">' + face + '<span><span class="kick2">Fans\' star so far · ' + esc(fan.getAttribute("data-month")) + "</span><b>" + esc(p[0]) + "</b>Rated " + w.avg.toFixed(1) + " out of 5 from " + w.n + " ratings.</span></a>";
    }).catch(function () {});
  }

  // Most loved (home)
  var loved = $("#loved");
  if (loved) {
    fetch("/api/rate?top=8").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      var names = JSON.parse(loved.getAttribute("data-names")), rows = (d.top || []).filter(function (x) { return names[x.id]; });
      if (!rows.length) return;
      var colors = { Film: "#6C8CFF", Music: "#FF8A3C", Sport: "#3CCB8E", Media: "#C77DFF" };
      loved.innerHTML = rows.map(function (x, i) {
        var p = names[x.id], face = p[4] ? '<span class="face sm"><img src="' + esc(p[4]) + '" alt="" loading="lazy"></span>' : '<span class="face sm mono" style="background:' + colors[p[2]] + '" aria-hidden="true">' + esc(p[3]) + "</span>";
        return '<a class="row" href="/star/' + p[1] + '/"><span class="rk">' + (i + 1) + "</span>" + face + '<span class="who"><b>' + esc(p[0]) + "</b><small>" + x.n + (x.n === 1 ? " rating" : " ratings") + '</small></span><span class="val gold">' + x.avg.toFixed(1) + "</span></a>";
      }).join("");
    }).catch(function () {});
  }
})();
