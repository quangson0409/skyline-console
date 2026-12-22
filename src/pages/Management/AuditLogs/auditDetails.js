/**
 * Request values of an audit event (audit-proxy `details`, secrets already masked there) as short `key: value`
 * pairs for the list. A body with one wrapper key ({ security_group_rule: {...} }) is unwrapped; nested objects
 * become dotted keys.
 */
const MAX_PAIRS = 6;

const flatten = (node, prefix, out) => {
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    for (const [k, v] of Object.entries(node)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else if (Array.isArray(node)) {
    out.push([prefix, node.every((x) => x === null || typeof x !== 'object') ? node.join(', ') : `[${node.length}]`]);
  } else {
    out.push([prefix, node === null ? 'null' : String(node)]);
  }
  return out;
};

/** [[key, value], ...] of a details object; [] when there is none */
export function detailPairs(details) {
  if (!details || typeof details !== 'object') return details ? [['', String(details)]] : [];
  const keys = Object.keys(details);
  const body =
    keys.length === 1 && details[keys[0]] && typeof details[keys[0]] === 'object' && !Array.isArray(details[keys[0]])
      ? details[keys[0]]
      : details;
  return flatten(body, '', []);
}

/** one line for the table: the first pairs, then how many more */
export function detailSummary(details) {
  const pairs = detailPairs(details).filter(([, v]) => v !== '' && v !== 'null');
  if (!pairs.length) return '';
  const shown = pairs.slice(0, MAX_PAIRS).map(([k, v]) => (k ? `${k}: ${v}` : v));
  return pairs.length > MAX_PAIRS ? `${shown.join(' · ')} · +${pairs.length - MAX_PAIRS}` : shown.join(' · ');
}
