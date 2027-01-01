/**
 * A page named the way a person names it (2 Jan: a stranger read "Opened /bookings" in Watch's step text):
 * "/bookings" is Bookings, "/my-rooms/42" is My rooms, "/" is the home page, another site is its name.
 * One rule for every place a run says where it went: the footage (page-scripts.ts puts this source in the page),
 * Watch the run (watch.html carries it word for word; test/newcomer-fixes.test.ts keeps the two the same) and the
 * fix page. Plain browser JavaScript, so it goes into a page as it is.
 */
export const PAGE_NAME_JS = String.raw`function pageName(url, from) {
  try {
    const x = new URL(url);
    let site = '';
    try { if (from && new URL(from).host !== x.host) site = x.host.replace(/^www\./, ''); } catch (e) { /* the path alone */ }
    const parts = decodeURIComponent(x.pathname).split('/').filter(Boolean);
    // the last part that reads as a word: not an id, a number or a long code
    const word = (s) => /[a-z]/i.test(s) && !/^[0-9a-f-]{8,}$/i.test(s) && !/^\d+$/.test(s);
    let part = '';
    for (let i = parts.length - 1; i >= 0; i--) if (word(parts[i])) { part = parts[i]; break; }
    let name = part.replace(/\.(html?|php|aspx?)$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_+.]+/g, ' ').trim().toLowerCase();
    if (name === 'index' || name === 'home') name = '';
    name = name ? name[0].toUpperCase() + name.slice(1) : '';
    if (name.length > 40) name = name.slice(0, 39) + '…';
    if (site) return name ? name + ' on ' + site : site;
    return name || 'the home page';
  } catch (e) { return 'the next page'; }
}`;

/** The same rule, here. */
export const pageName = new Function(`${PAGE_NAME_JS}; return pageName;`)() as (url: string, from?: string) => string;
