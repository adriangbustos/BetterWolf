// Read public Pinterest RSS feeds for the legacy public-links widget.

const FEED_TTL = 10 * 60 * 1000;
const feedCache = new Map();

/** "user", "@user", "user/board", or a Pinterest profile/board URL -> feed details. */
export function toFeed(input) {
  let s = String(input || '').trim().replace(/^@/, '');
  if (!s) return null;
  let parts;
  if (/pinterest\.|^https?:/i.test(s)) {
    let u;
    try { u = new URL(/^https?:/i.test(s) ? s : 'https://' + s); } catch { return null; }
    if (!/(^|\.)pinterest\.[a-z.]+$/i.test(u.hostname)) return null;
    parts = u.pathname.split('/').filter(Boolean);
  } else {
    parts = s.split('/').filter(Boolean);
  }
  parts = parts.map((p) => p.replace(/\.rss$/i, '')).filter((p) => p !== 'feed');
  const [user, board] = parts;
  if (!user || !/^[\w.-]+$/.test(user) || ['pin', 'search', 'ideas', 'today', 'business'].includes(user.toLowerCase())) return null;
  if (board && !/^[\w%.-]+$/.test(board)) return null;
  return board
    ? { feed: `https://www.pinterest.com/${user}/${board}.rss`, label: `${user}/${decodeURIComponent(board)}` }
    : { feed: `https://www.pinterest.com/${user}/feed.rss`, label: `@${user}` };
}

async function readFeed({ feed, label }, force = false) {
  const cached = feedCache.get(feed);
  if (cached && !force && Date.now() - cached.at < FEED_TTL) return cached.pins;
  const response = await fetch(feed, { credentials: 'omit', cache: 'no-store' });
  if (!response.ok) throw new Error(`${label}: ${response.status}`);
  const xml = new DOMParser().parseFromString(await response.text(), 'text/xml');
  if (xml.querySelector('parsererror')) throw new Error(`${label}: not a feed`);
  const pins = [...xml.querySelectorAll('item')].map((item) => {
    const get = (tag) => item.querySelector(tag)?.textContent?.trim() || '';
    const description = get('description');
    const src = /<img[^>]+src="([^"]+)"/i.exec(description)?.[1] || '';
    return {
      link: get('link') || get('guid'),
      title: get('title').slice(0, 140),
      img: src.replace(/\/(\d+x|\d+x\d+(_RS)?)\//, '/474x/'),
      date: Date.parse(get('pubDate')) || 0,
      source: label,
    };
  }).filter((pin) => pin.link && pin.img);
  feedCache.set(feed, { at: Date.now(), pins });
  return pins;
}

/** Newest pins across feeds, without duplicates. */
export async function loadPins(feeds, { max = 9, force = false } = {}) {
  const results = await Promise.allSettled(feeds.map((feed) => readFeed(feed, force)));
  const failed = feeds.filter((_, i) => results[i].status === 'rejected').map((feed) => feed.label);
  const seen = new Set();
  const pins = results.flatMap((result) => result.status === 'fulfilled' ? result.value : [])
    .sort((a, b) => b.date - a.date)
    .filter((pin) => seen.has(pin.link) ? false : seen.add(pin.link))
    .slice(0, max);
  return { pins, failed };
}
