// Daily share card: draws today's top five on a canvas (text only) and prepares a caption.
(function () {
  var c = document.getElementById("card"), cap = document.getElementById("cap"); if (!c) return;
  var fmt = function (n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "k" : String(n); };
  Promise.all([fetch("/data/share.json").then(function (r) { return r.json(); }), document.fonts ? document.fonts.ready : null]).then(function (res) {
    var d = res[0], x = c.getContext("2d"), W = 1080, H = 1350;
    x.fillStyle = "#0E0F13"; x.fillRect(0, 0, W, H);
    x.textBaseline = "alphabetic";
    x.font = "700 44px 'Space Grotesk', system-ui, sans-serif"; x.fillStyle = "#F2F0EA"; x.fillText("CELEBS", 80, 130); var w = x.measureText("CELEBS").width; x.fillStyle = "#FF5A3C"; x.fillText("MAP", 80 + w, 130);
    x.fillStyle = "#FF7A5C"; x.font = "600 30px Inter, system-ui, sans-serif"; x.fillText("MOST SEARCHED · " + d.label.toUpperCase(), 80, 230);
    x.fillStyle = "#F2F0EA"; x.font = "700 84px 'Space Grotesk', system-ui, sans-serif"; x.fillText("Who everyone", 80, 340); x.fillText("is looking up", 80, 430);
    d.top.forEach(function (p, i) {
      var y = 560 + i * 140;
      x.fillStyle = "#262A35"; x.fillRect(80, y - 78, W - 160, 2);
      x.fillStyle = i === 0 ? "#FF5A3C" : "#9AA0AE"; x.font = "700 56px 'Space Grotesk', system-ui, sans-serif"; x.fillText(String(i + 1), 80, y);
      x.fillStyle = "#F2F0EA"; x.font = "700 52px 'Space Grotesk', system-ui, sans-serif";
      var name = p.name; while (x.measureText(name).width > 560 && name.length > 4) name = name.slice(0, -2); if (name !== p.name) name += "…";
      x.fillText(name, 170, y - 8);
      x.fillStyle = "#9AA0AE"; x.font = "500 28px Inter, system-ui, sans-serif"; x.fillText((p.years ? p.years + " · " : "") + (p.spike ? "×" + p.spike + " a normal day" : "searches in one day"), 170, y + 34);
      x.fillStyle = "#F5C542"; x.font = "700 56px 'Space Grotesk', system-ui, sans-serif"; x.textAlign = "right"; x.fillText(fmt(p.day), W - 80, y); x.textAlign = "left";
    });
    x.fillStyle = "#9AA0AE"; x.font = "500 30px Inter, system-ui, sans-serif"; x.fillText("See why at celebsmap.com", 80, H - 80);
    cap.value = "Who everyone was looking up on " + d.label + ":\n\n" + d.top.map(function (p, i) { return (i + 1) + ". " + p.name + " — " + fmt(p.day) + " searches"; }).join("\n") + "\n\nWhy each one is trending: celebsmap.com\n\n#celebrity #trending #celebsmap";
    document.getElementById("dl").addEventListener("click", function () { c.toBlob(function (b) { var a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "celebsmap-" + (d.day || "today") + ".png"; a.click(); }); });
    document.getElementById("cp").addEventListener("click", function () { cap.select(); if (navigator.clipboard) navigator.clipboard.writeText(cap.value); this.textContent = "Copied"; });
  }).catch(function () {});
})();
