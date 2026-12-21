/**
 * Network log entries (Neutron packet logging on ML2/OVN).
 *
 * ovn-controller writes one `acl_log` line per logged packet on the chassis that handled it, tagged
 * name="neutron-<log object id>". Kolla's fluentd ships these lines to the central OpenSearch with
 * programname "ovn_controller" and the text after the log level in `Payload`. The console cannot reach
 * OpenSearch (no auth on it, no CORS), so this module searches it on the console's behalf, admins only.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const IPV6 = /^[0-9a-f:]+$/i;
const VERDICTS = new Set(['allow', 'drop', 'reject']);
const DIRECTIONS = new Set(['from-lport', 'to-lport']);

export const isLogId = (id) => UUID.test(String(id || ''));

/**
 * Parses the Payload of an acl_log line, e.g.
 * name="neutron-<id>", verdict=drop, severity=info, direction=to-lport: tcp,vlan_tci=0x0000,...,nw_src=10.0.29.5,
 * nw_dst=192.168.50.209,...,tp_src=39278,tp_dst=80,tcp_flags=syn
 * Returns null when the text is not an acl_log payload.
 */
export function parseAclLog(payload) {
  const text = String(payload || '');
  const head = /name="([^"]*)",\s*verdict=([\w-]+),\s*severity=([\w-]+),\s*direction=([\w-]+):\s*([^,\s]+)/.exec(text);
  if (!head) return null;
  const fields = {};
  for (const part of text.slice(head.index + head[0].length).split(',')) {
    const eq = part.indexOf('=');
    if (eq > 0) fields[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  const num = (v) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    name: head[1],
    verdict: head[2],
    severity: head[3],
    direction: head[4],
    protocol: head[5],
    src_ip: fields.nw_src || fields.ipv6_src || null,
    dst_ip: fields.nw_dst || fields.ipv6_dst || null,
    src_port: num(fields.tp_src),
    dst_port: num(fields.tp_dst),
    tcp_flags: fields.tcp_flags || null,
    icmp_type: num(fields.icmp_type ?? fields.icmpv6_type),
    icmp_code: num(fields.icmp_code ?? fields.icmpv6_code),
    src_mac: fields.dl_src || null,
    dst_mac: fields.dl_dst || null,
  };
}

/** Validates the query string. Returns { error } or { params }. */
export function parseEntryQuery(searchParams) {
  const get = (k) => (searchParams.get(k) || '').trim();
  const p = { limit: Math.min(Math.max(Number.parseInt(get('limit'), 10) || 100, 1), 500) };
  for (const k of ['from', 'to']) {
    if (!get(k)) continue;
    if (Number.isNaN(Date.parse(get(k)))) return { error: `invalid ${k}` };
    p[k] = new Date(get(k)).toISOString();
  }
  if (get('before')) {
    const n = Number(get('before'));
    if (!Number.isFinite(n) || n <= 0) return { error: 'invalid before' };
    p.before = n;
  }
  if (get('verdict')) {
    if (!VERDICTS.has(get('verdict'))) return { error: 'invalid verdict' };
    p.verdict = get('verdict');
  }
  if (get('direction')) {
    if (!DIRECTIONS.has(get('direction'))) return { error: 'invalid direction' };
    p.direction = get('direction');
  }
  if (get('ip')) {
    if (!IPV4.test(get('ip')) && !(get('ip').includes(':') && IPV6.test(get('ip')))) return { error: 'invalid ip' };
    p.ip = get('ip');
  }
  if (get('port')) {
    const n = Number(get('port'));
    if (!Number.isInteger(n) || n < 0 || n > 65535) return { error: 'invalid port' };
    p.port = n;
  }
  return { params: p };
}

const phrase = (q) => ({ match_phrase: { Payload: q } });

/** OpenSearch query body for one log object's entries, newest first. */
export function buildSearch(id, p) {
  const filter = [{ match_phrase: { programname: 'ovn_controller' } }, phrase(`neutron-${id}`)];
  const range = {};
  if (p.from) range.gte = p.from;
  if (p.to) range.lte = p.to;
  if (p.before) range.lt = p.before;
  if (Object.keys(range).length) filter.push({ range: { '@timestamp': { ...range, format: 'strict_date_optional_time||epoch_millis' } } });
  if (p.verdict) filter.push(phrase(`verdict=${p.verdict}`));
  if (p.direction) filter.push(phrase(`direction=${p.direction}`));
  if (p.ip) filter.push({ bool: { should: [phrase(p.ip)], minimum_should_match: 1 } });
  if (p.port !== undefined) {
    filter.push({ bool: { should: [phrase(`tp_src=${p.port}`), phrase(`tp_dst=${p.port}`)], minimum_should_match: 1 } });
  }
  return {
    size: p.limit + 1,
    sort: [{ '@timestamp': { order: 'desc' } }],
    track_total_hits: 10000,
    _source: ['@timestamp', 'Hostname', 'Payload'],
    query: { bool: { filter } },
  };
}

/** Maps an OpenSearch response to { entries, total, has_more, next_before }. */
export function toEntries(body, p) {
  const hits = body?.hits?.hits || [];
  const page = hits.slice(0, p.limit);
  const entries = [];
  for (const h of page) {
    const parsed = parseAclLog(h._source?.Payload);
    if (!parsed) continue;
    entries.push({ id: h._id, ts: h._source['@timestamp'], host: h._source.Hostname || null, ...parsed });
  }
  const hasMore = hits.length > p.limit;
  const lastSort = page.length ? page[page.length - 1].sort?.[0] : null;
  const total = body?.hits?.total;
  return {
    entries,
    total: typeof total === 'object' ? total.value : (total ?? entries.length),
    total_is_lower_bound: typeof total === 'object' && total.relation === 'gte',
    has_more: hasMore,
    next_before: hasMore && Number.isFinite(lastSort) ? lastSort : null,
  };
}

export async function searchEntries(cfg, id, p, fetchImpl = fetch) {
  const res = await fetchImpl(`${cfg.opensearchUrl}/${cfg.opensearchIndex}/_search`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cfg.opensearchAuth ? { authorization: cfg.opensearchAuth } : {}) },
    body: JSON.stringify(buildSearch(id, p)),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`opensearch answered ${res.status}`);
  return toEntries(await res.json(), p);
}
