// CelebsMap front-end: relative times, rumor filter, search, ratings. No third-party code.
(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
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

  // Ratings
  var mem = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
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
