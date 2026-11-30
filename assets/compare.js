// Compare two people side by side. Data: /data/compare.json
(function () {
  var box = document.getElementById("cmp"), A = document.getElementById("ca"), B = document.getElementById("cb"), dl = document.getElementById("cnames");
  if (!box) return;
  var COL = { Film: "#6C8CFF", Music: "#FF8A3C", Sport: "#3CCB8E", Media: "#C77DFF" };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var fmt = function (n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "k" : String(n); };
  fetch("/data/compare.json").then(function (r) { return r.json(); }).then(function (D) {
    var byName = {}, bySlug = {};
    D.forEach(function (p) { byName[p[0].toLowerCase()] = p; bySlug[p[1]] = p; });
    dl.innerHTML = D.map(function (p) { return '<option value="' + esc(p[0]) + '">'; }).join("");
    var q = new URLSearchParams(location.search), a = bySlug[q.get("a")] || D[0], b = bySlug[q.get("b")] || D[1];
    var age = function (p) { if (!p[5] || p[5].length < 4) return null; var end = p[6] ? new Date(p[6].length === 4 ? p[6] + "-07-01" : p[6]) : new Date(); return Math.floor((end - new Date(p[5].length === 4 ? p[5] + "-07-01" : p[5])) / 31557600000); };
    var col = function (p, o) {
      var face = p[11] ? '<span class="face"><img src="' + esc(p[11]) + '" alt="' + esc(p[0]) + '"></span>' : '<span class="face mono" style="background:' + COL[p[2]] + '" aria-hidden="true">' + esc(p[12]) + "</span>";
      var row = function (label, val, win) { return '<div class="cmrow' + (win ? " win" : "") + '"><span>' + label + "</span><b>" + val + "</b></div>"; };
      var max = Math.max.apply(null, p[13].concat(o[13]).concat([1]));
      return '<div class="cmcol">' + face + '<h2><a href="/star/' + p[1] + '/">' + esc(p[0]) + "</a></h2><small>" + esc(p[14]) + (p[10] ? " · " + esc(p[10]) : "") + "</small>" +
        row("Searches, " + esc(box.getAttribute("data-month")), fmt(p[3]), p[3] > o[3]) + row("Search rank", "#" + p[4], p[4] < o[4]) + row("Searches yesterday", p[15] ? fmt(p[15]) : "–", p[15] > o[15]) +
        row(p[6] ? "Age at death" : "Age", age(p) == null ? "–" : age(p), false) + row("Active since", p[9] || "–", p[9] && (!o[9] || p[9] < o[9])) +
        row("Awards on record", p[7], p[7] > o[7]) + row("Nominations on record", p[8], p[8] > o[8]) +
        '<div class="cmbars" role="img" aria-label="Monthly searches over the last year">' + p[13].map(function (v) { return '<i style="height:' + Math.max(2, Math.round(v / max * 82)) + 'px"></i>'; }).join("") + "</div><small>Monthly searches, last 12 months (same scale for both)</small></div>";
    };
    var draw = function () { A.value = a[0]; B.value = b[0]; box.innerHTML = col(a, b) + col(b, a); try { history.replaceState(null, "", "?a=" + a[1] + "&b=" + b[1]); } catch (e) {} };
    var pick = function (inp, set) { inp.addEventListener("change", function () { var p = byName[inp.value.trim().toLowerCase()]; if (p) { set(p); draw(); } }); };
    pick(A, function (p) { a = p; }); pick(B, function (p) { b = p; });
    draw();
  }).catch(function () { box.innerHTML = '<p class="empty">The comparison data could not be loaded.</p>'; });
})();
