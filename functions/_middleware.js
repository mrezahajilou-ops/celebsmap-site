// Google AdSense (28 Nov 2026): adds the AdSense loader to the <head> of every HTML page at the edge, so pages
// rebuilt by the data jobs never lose it. Account pub-7057593320510341 (Reza's AdSense, shared by all his sites).
// Which ads show is set in the AdSense dashboard (Auto ads); the EU consent banner is Google's CMP from AdSense.
// /ads.txt is a static file in the repo root. Any error here returns the page unchanged.
const TAG = '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7057593320510341" crossorigin="anonymous"></script>';

export async function onRequest(ctx) {
  const res = await ctx.next();
  try {
    const type = res.headers.get('content-type') || '';
    if (!type.includes('text/html')) return res;
    let seen = false;
    return new HTMLRewriter()
      .on('script[src*="adsbygoogle.js"]', { element() { seen = true; } })
      .on('head', { element(el) { el.onEndTag(end => { if (!seen) end.before(TAG, { html: true }); }); } })
      .transform(res);
  } catch (e) {
    return res;
  }
}
