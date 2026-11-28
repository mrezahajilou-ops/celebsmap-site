// Birthplace map: Natural Earth land (public domain) + one dot per tracked person.
(function () {
  var box = document.getElementById("map"), info = document.getElementById("mapinfo");
  if (!box || !window.d3 || !window.topojson) return;
  var colors = { Film: "#6C8CFF", Music: "#FF8A3C", Sport: "#3CCB8E", Media: "#C77DFF" };
  Promise.all([fetch("/vendor/countries-50m.json").then(function (r) { return r.json(); }), fetch("/data/places.json").then(function (r) { return r.json(); })]).then(function (res) {
    var world = res[0], places = res[1], W = 1000, H = 500;
    var key = Object.keys(world.objects)[0], land = topojson.feature(world, world.objects[key]);
    var proj = d3.geoNaturalEarth1().fitSize([W, H], { type: "Sphere" }), path = d3.geoPath(proj);
    var svg = d3.select(box).append("svg").attr("viewBox", "0 0 " + W + " " + H).attr("role", "img").attr("aria-label", "World map of celebrity birthplaces");
    var g = svg.append("g");
    g.append("path").attr("d", path({ type: "Sphere" })).attr("fill", "#12141A");
    g.append("path").attr("d", path(land)).attr("fill", "#262A35").attr("stroke", "#3A3F4D").attr("stroke-width", .4);
    g.selectAll("a").data(places).enter().append("a").attr("href", function (d) { return "/star/" + d[1] + "/"; })
      .append("circle").attr("r", 4).attr("fill", function (d) { return colors[d[4]] || "#fff"; }).attr("stroke", "#0E0F13").attr("stroke-width", .8)
      .attr("transform", function (d) { var p = proj([d[2], d[3]]); return "translate(" + p[0] + "," + p[1] + ")"; })
      .on("mouseenter focus", function (e, d) { info.textContent = d[0] + (d[5] ? " · born in " + d[5] : ""); })
      .append("title").text(function (d) { return d[0] + (d[5] ? " · " + d[5] : ""); });
    svg.call(d3.zoom().scaleExtent([1, 12]).translateExtent([[0, 0], [W, H]]).on("zoom", function (e) { g.attr("transform", e.transform); g.selectAll("circle").attr("r", 4 / Math.sqrt(e.transform.k)); }));
    info.textContent = places.length + " birthplaces. Blue: film & TV, orange: music, green: sport, purple: media. Pinch or scroll to zoom.";
  }).catch(function () { info.textContent = "The map could not be loaded."; });
})();
