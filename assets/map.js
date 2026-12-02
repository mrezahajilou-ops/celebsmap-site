// Celebrity map. Default view: the people in today's news, sized by how many looked them up, numbered to match the list.
// "All names" view: one small dot per tracked person. Land: Natural Earth (public domain).
(function () {
  var box = document.getElementById("map"), info = document.getElementById("mapinfo"), list = document.getElementById("maplist");
  if (!box || !window.d3 || !window.topojson) return;
  var colors = { Film: "#6C8CFF", Music: "#FF8A3C", Sport: "#3CCB8E", Media: "#C77DFF" }, W = 1000, H = 520, k = 1;
  var fmt = function (n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "k" : String(n); };
  var get = function (u) { return fetch(u).then(function (r) { return r.json(); }); };
  Promise.all([get("/vendor/countries-50m.json"), get("/data/mapnews.json")]).then(function (res) {
    var world = res[0], news = res[1];
    var key = Object.keys(world.objects)[0], land = topojson.feature(world, world.objects[key]);
    var proj = d3.geoNaturalEarth1().fitSize([W, H], { type: "Sphere" }), path = d3.geoPath(proj);
    var svg = d3.select(box).append("svg").attr("viewBox", "0 0 " + W + " " + H).attr("role", "img").attr("aria-label", "World map of the celebrities in today's news, by birthplace");
    var g = svg.append("g");
    g.append("path").attr("d", path({ type: "Sphere" })).attr("fill", "#12141A");
    g.append("path").attr("d", path(land)).attr("fill", "#262B37").attr("stroke", "#3A4050").attr("stroke-width", .4);
    var gAll = g.append("g").attr("class", "all").style("display", "none"), gNews = g.append("g").attr("class", "news");

    // Bubbles: area follows lookups; neighbours are nudged apart so London or Los Angeles do not pile up.
    var max = d3.max(news, function (d) { return d.d; }) || 1, rad = d3.scaleSqrt().domain([0, max]).range([7, 30]);
    news.forEach(function (d, i) { var p = proj([d.lon, d.lat]); d.i = i; d.x0 = p[0]; d.y0 = p[1]; d.x = p[0]; d.y = p[1]; d.r = Math.max(i < 10 ? 12 : 7, rad(d.d)); });
    if (d3.forceSimulation) { var sim = d3.forceSimulation(news).force("x", d3.forceX(function (d) { return d.x0; }).strength(.6)).force("y", d3.forceY(function (d) { return d.y0; }).strength(.6)).force("c", d3.forceCollide(function (d) { return d.r + 1.5; }).iterations(3)).stop(); for (var t = 0; t < 140; t++) sim.tick(); }
    gNews.selectAll("line").data(news.filter(function (d) { return Math.hypot(d.x - d.x0, d.y - d.y0) > d.r; })).enter().append("line").attr("x1", function (d) { return d.x0; }).attr("y1", function (d) { return d.y0; }).attr("x2", function (d) { return d.x; }).attr("y2", function (d) { return d.y; }).attr("stroke", "#8A90A0").attr("stroke-width", .6);
    var node = gNews.selectAll("a").data(news.slice().reverse()).enter().append("a").attr("href", function (d) { return "/star/" + d.s + "/"; }).attr("class", "bub").attr("transform", function (d) { return "translate(" + d.x + "," + d.y + ")"; });
    node.append("circle").attr("r", function (d) { return d.r; }).attr("fill", function (d) { return colors[d.c] || "#fff"; }).attr("fill-opacity", function (d) { return d.i < 10 ? .92 : .55; }).attr("stroke", "#0E0F13").attr("stroke-width", 1.2);
    node.filter(function (d) { return d.i < 10; }).append("text").attr("class", "bnum").attr("text-anchor", "middle").attr("dy", ".35em").attr("font-size", function (d) { return Math.min(17, d.r * 1.1); }).text(function (d) { return d.i + 1; });
    node.append("title").text(function (d) { return d.n + " · " + fmt(d.d) + " lookups" + (d.pl ? " · born in " + d.pl : ""); });

    // Name labels for the top ten, placed on whichever side is free.
    var taken = news.map(function (d) { return [d.x - d.r, d.y - d.r, d.x + d.r, d.y + d.r]; }), hit = function (b) { return b[0] < 4 || b[2] > W - 4 || b[1] < 4 || b[3] > H - 4 || taken.some(function (o) { return b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]; }); };
    news.slice(0, 10).forEach(function (d) {
      var w = d.n.length * 9.6 + 8, h = 21, o = d.r + 4, spots = [[d.x + o, d.y - h / 2, "start"], [d.x - o - w, d.y - h / 2, "end"], [d.x - w / 2, d.y - o - h, "middle"], [d.x - w / 2, d.y + o, "middle"], [d.x + o * .7, d.y - o - h * .6, "start"], [d.x + o * .7, d.y + o * .6, "start"], [d.x - o * .7 - w, d.y - o - h * .6, "end"], [d.x - o * .7 - w, d.y + o * .6, "end"]];
      for (var j = 0; j < spots.length; j++) { var s = spots[j], b = [s[0], s[1], s[0] + w, s[1] + h]; if (!hit(b)) { taken.push(b); gNews.append("text").attr("class", "blab").attr("data-i", d.i).attr("x", s[2] === "start" ? s[0] + 3 : s[2] === "end" ? s[0] + w - 3 : s[0] + w / 2).attr("y", s[1] + 15.5).attr("text-anchor", s[2]).text(d.n); break; } }
    });

    var show = function (d) { info.innerHTML = ""; var b = document.createElement("b"); b.textContent = d.n; info.appendChild(b); info.appendChild(document.createTextNode(" · " + fmt(d.d) + " lookups" + (d.x >= 1.5 ? " · " + (d.x >= 10 ? Math.round(d.x) : d.x) + "× a normal day" : "") + (d.pl ? " · born in " + d.pl : "") + (d.h ? " · “" + d.h + "”" : ""))); };
    var mark = function (i) { gNews.selectAll("a.bub").classed("hot", function (d) { return d.i === i; }).classed("dim", function (d) { return i != null && d.i !== i; }); if (list) list.querySelectorAll("li").forEach(function (li) { li.classList.toggle("hot", +li.dataset.i === i); }); };
    node.on("mouseenter focus", function (e, d) { show(d); mark(d.i); }).on("mouseleave blur", function () { mark(null); });
    if (list) list.querySelectorAll("li").forEach(function (li) { var d = news[+li.dataset.i]; if (!d) return; li.addEventListener("mouseenter", function () { show(d); mark(d.i); }); li.addEventListener("mouseleave", function () { mark(null); }); });

    // Zoom: circles and text keep their size on screen.
    var rescale = function () { gNews.selectAll("a.bub").attr("transform", function (d) { return "translate(" + d.x + "," + d.y + ") scale(" + 1 / Math.sqrt(k) + ")"; }); gNews.selectAll("text.blab").attr("font-size", 17 / Math.sqrt(k)); gNews.selectAll("line").attr("stroke-width", .6 / k); gAll.selectAll("circle").attr("r", 3 / Math.sqrt(k)); };
    svg.call(d3.zoom().scaleExtent([1, 12]).translateExtent([[0, 0], [W, H]]).on("zoom", function (e) { k = e.transform.k; g.attr("transform", e.transform); rescale(); }));

    // "All names": loaded only when asked for.
    var loaded = false, hint = "Point at a circle, or at a name in the list, to see why they are in the news.";
    var setMode = function (m) {
      document.querySelectorAll(".mapmode [data-mode]").forEach(function (b) { var on = b.dataset.mode === m; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
      gNews.style("display", m === "news" ? null : "none"); gAll.style("display", m === "all" ? null : "none"); if (list) list.classList.toggle("off", m !== "news");
      info.textContent = m === "news" ? hint : "Each dot is one birthplace. Point at a dot for the name; tap to open the profile.";
      if (m === "all" && !loaded) { loaded = true; get("/data/places.json").then(function (places) {
        gAll.selectAll("a").data(places).enter().append("a").attr("href", function (d) { return "/star/" + d[1] + "/"; }).append("circle").attr("r", 3 / Math.sqrt(k)).attr("fill", function (d) { return colors[d[4]] || "#fff"; }).attr("fill-opacity", .75).attr("stroke", "#0E0F13").attr("stroke-width", .5)
          .attr("transform", function (d) { var p = proj([d[2], d[3]]); return "translate(" + p[0] + "," + p[1] + ")"; }).on("mouseenter focus", function (e, d) { info.textContent = d[0] + (d[5] ? " · born in " + d[5] : ""); }).append("title").text(function (d) { return d[0] + (d[5] ? " · " + d[5] : ""); });
      }); }
    };
    document.querySelectorAll(".mapmode [data-mode]").forEach(function (b) { b.addEventListener("click", function () { setMode(b.dataset.mode); }); });
    info.textContent = hint;
  }).catch(function () { info.textContent = "The map could not be loaded."; });
})();
