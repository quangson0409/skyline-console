/**
 * What an audit event may keep of a request body:
 *   - fieldNames: the names of the changed fields;
 *   - requestDetails: the values too, with every value under a secret looking key replaced by '***' (passwords,
 *     tokens, credentials, keys, user_data, certificates, payloads), strings, lists and depth bounded.
 * This module also strips query strings and short-cuts for error messages.
 */
const MAX_FIELDS = 40;
const MAX_DETAILS = 2000; // characters of JSON
const MAX_STRING = 200;
const MAX_ITEMS = 10;
const MAX_DEPTH = 4;
export const MASK = '***';
// a key matching this is never stored with its value; *_name / *_id of keys (key_name, keypair) stay readable
const SECRET_KEY =
  /pass(word|wd|phrase)?|secret|token|credential|private|user_?data|cert|signature|cookie|authorization|otp|receipt|payload|personality|^contents?$|(^|_)key(s)?$|^key_?(data|material)$|public_key/i;

export const isSecretKey = (key) => SECRET_KEY.test(String(key));

/** Request values for the audit log, secrets masked; null when there is nothing to keep. */
export function requestDetails(body) {
  if (!body || typeof body !== 'object') return null;
  const clean = (node, depth) => {
    if (node === null || typeof node === 'boolean' || typeof node === 'number') return node;
    if (typeof node === 'string') return node.length > MAX_STRING ? `${node.slice(0, MAX_STRING)}…` : node;
    if (depth >= MAX_DEPTH) return '…';
    if (Array.isArray(node)) {
      const items = node.slice(0, MAX_ITEMS).map((x) => clean(x, depth + 1));
      if (node.length > MAX_ITEMS) items.push(`… ${node.length - MAX_ITEMS} more`);
      return items;
    }
    if (typeof node !== 'object') return null;
    const out = {};
    for (const [k, v] of Object.entries(node)) out[k] = isSecretKey(k) ? MASK : clean(v, depth + 1);
    return out;
  };
  const details = clean(body, 0);
  let json = JSON.stringify(details);
  if (json.length <= MAX_DETAILS) return json === '{}' ? null : json;
  // too big: keep the first level only (nested objects summarized)
  const flat = {};
  const top = Object.keys(details).length === 1 && details[Object.keys(details)[0]] && typeof details[Object.keys(details)[0]] === 'object' ? details[Object.keys(details)[0]] : details;
  for (const [k, v] of Object.entries(top)) flat[k] = v && typeof v === 'object' ? (Array.isArray(v) ? `[${v.length}]` : '{…}') : v;
  json = JSON.stringify(flat);
  return json.length <= MAX_DETAILS ? json : `${json.slice(0, MAX_DETAILS - 1)}…`;
}

/**
 * id and name of the resource a POST created, from the response: { <type>: { id, name } } (Nova, Neutron, Cinder,
 * Octavia...) or { id, name } (Glance, Heat stacks...). Null when the answer has no id.
 */
export function createdResource(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const pick = (o) => (o && typeof o === 'object' && !Array.isArray(o) && (typeof o.id === 'string' || typeof o.id === 'number') ? { id: String(o.id), name: typeof o.name === 'string' && o.name ? o.name : null } : null);
  const direct = pick(json);
  if (direct) return direct;
  const keys = Object.keys(json);
  return keys.length === 1 ? pick(json[keys[0]]) : null;
}

export function fieldNames(body, depth = 1) {
  const out = new Set();
  const walk = (node, prefix, level) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    for (const key of Object.keys(node)) {
      if (out.size >= MAX_FIELDS) return;
      const full = prefix ? `${prefix}.${key}` : key;
      if (level > 0 && node[key] && typeof node[key] === 'object' && !Array.isArray(node[key])) walk(node[key], full, level - 1);
      else out.add(full);
    }
  };
  walk(body, '', depth);
  return [...out].sort();
}

/** path without query string / fragment, bounded */
export const cleanPath = (url) => String(url).split(/[?#]/)[0].slice(0, 500);

/** short upstream error message (no stack traces, bounded) */
export function errorMessage(json, text = '') {
  let msg = '';
  if (json && typeof json === 'object') {
    const pick = (o) => o && (o.message || o.faultstring || o.error_message || o.detail || (typeof o.error === 'string' ? o.error : ''));
    msg = pick(json) || pick(json.error) || pick(json.NeutronError) || pick(Object.values(json)[0]);
  }
  if (!msg && text) msg = String(text);
  return String(msg || '').replace(/\s+/g, ' ').trim().slice(0, 300);
}
