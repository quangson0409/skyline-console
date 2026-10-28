/**
 * Pure helpers of the Ctrl+K command palette: page index from the sidebar menus,
 * ranking, query classification and the recent-pages list.
 */

const UUID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const IP_RE = /^(\d{1,3}\.){1,3}\d{0,3}$|^[0-9a-f:]*:[0-9a-f:]+$/i;

export const isUuid = (q = '') => UUID_RE.test(q.trim());
export const isIpLike = (q = '') => IP_RE.test(q.trim());
export const escapeRegex = (q = '') => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const normalize = (s = '') =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

/**
 * Leaf pages of a menu. `menu` is built with the UI translation, `sourceMenu` with the identity
 * translation (same shape), so a page is found by its English name in any language.
 */
export const flattenMenu = (menu = [], sourceMenu = [], scope = 'project') => {
  const pages = [];
  const walk = (items, sources, group) =>
    items.forEach((item, i) => {
      const src = sources[i] || {};
      if (item.children?.length) {
        walk(item.children, src.children || [], { label: item.label, source: src.label });
        return;
      }
      const path = item.path || item.key;
      if (typeof path !== 'string' || !path.startsWith('/')) return;
      pages.push({
        id: `page:${path}`,
        type: 'page',
        title: item.label,
        group: group?.label || '',
        path,
        scope,
        keywords: [src.label, group?.source, path.replace(/[/-]/g, ' ')].filter(Boolean).join(' '),
      });
    });
  walk(menu, sourceMenu, null);
  return pages;
};

/** 0 = no match; higher is better. Every query word must appear somewhere in the item. */
export const scoreItem = (item, query) => {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const title = normalize(item.title);
  const haystack = `${title} ${normalize(item.group)} ${normalize(item.keywords)}`;
  if (!words.every((w) => haystack.includes(w))) return 0;
  const q = words.join(' ');
  let score = 1;
  if (title === q) score += 100;
  else if (title.startsWith(q)) score += 60;
  else if (title.split(/\s+/).some((part) => part.startsWith(words[0]))) score += 30;
  else if (title.includes(words[0])) score += 15;
  return score;
};

export const searchItems = (items, query, limit = 8) =>
  items
    .map((item) => ({ item, score: scoreItem(item, query) }))
    .filter((r) => r.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        String(a.item.title).length - String(b.item.title).length ||
        String(a.item.title).localeCompare(String(b.item.title))
    )
    .slice(0, limit)
    .map((r) => r.item);

export const RECENT_KEY = 'skyline_recent_pages';
export const RECENT_MAX = 6;

export const pushRecent = (list = [], path, max = RECENT_MAX) =>
  [path, ...list.filter((p) => p !== path)].slice(0, max);

export const readRecent = () => {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list) ? list.filter((p) => typeof p === 'string') : [];
  } catch {
    return [];
  }
};

export const writeRecent = (list) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // storage unavailable: recents are a convenience only
  }
};
