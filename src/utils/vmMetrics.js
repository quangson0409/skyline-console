// Pure helpers for the instance Monitor tab: rates from consecutive Nova server diagnostics samples (2.48+ format),
// a rolling sample buffer, and the matching of diagnostics disks / NICs to Prometheus devices and Neutron ports.

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// Per-second rate of a cumulative counter. null when a sample is missing or the counter went backwards
// (VM reboot or live migration resets the counters): that point is skipped instead of drawing a spike.
function rate(prevVal, curVal, elapsedSec, factor = 1) {
  const p = num(prevVal);
  const c = num(curVal);
  if (p === null || c === null || !(elapsedSec > 0) || c < p) return null;
  return ((c - p) * factor) / elapsedSec;
}

function cpuPercent(prev, cur, elapsedSec) {
  const prevCpus = Array.isArray(prev.cpu_details) ? prev.cpu_details : [];
  const curCpus = Array.isArray(cur.cpu_details) ? cur.cpu_details : [];
  if (!curCpus.length || !(elapsedSec > 0)) return null;
  let delta = 0;
  for (let i = 0; i < curCpus.length; i += 1) {
    const c = curCpus[i];
    const p = prevCpus.find((x) => x && c && x.id === c.id) || prevCpus[i];
    const d = rate(p && p.time, c && c.time, 1);
    if (d === null) return null;
    delta += d;
  }
  const cpus = num(cur.num_cpus) || curCpus.length;
  const pct = (delta / (elapsedSec * 1e9 * cpus)) * 100;
  return Math.min(100, Math.max(0, pct));
}

export function diagRates(prev, cur, elapsedSec) {
  if (!prev || !cur) return null;
  const prevDisks = Array.isArray(prev.disk_details) ? prev.disk_details : [];
  const curDisks = Array.isArray(cur.disk_details) ? cur.disk_details : [];
  const disks = curDisks.map((d, index) => {
    const p = prevDisks[index] || {};
    return {
      index,
      readBps: rate(p.read_bytes, d.read_bytes, elapsedSec),
      writeBps: rate(p.write_bytes, d.write_bytes, elapsedSec),
      readIops: rate(p.read_requests, d.read_requests, elapsedSec),
      writeIops: rate(p.write_requests, d.write_requests, elapsedSec),
    };
  });

  const prevNics = Array.isArray(prev.nic_details) ? prev.nic_details : [];
  const curNics = Array.isArray(cur.nic_details) ? cur.nic_details : [];
  const macKey = (m) => String(m || '').toLowerCase();
  const nics = curNics.map((n) => {
    const p = prevNics.find((x) => x && macKey(x.mac_address) === macKey(n.mac_address)) || {};
    return {
      mac: n.mac_address,
      rxBps: rate(p.rx_octets, n.rx_octets, elapsedSec, 8),
      txBps: rate(p.tx_octets, n.tx_octets, elapsedSec, 8),
      rxPps: rate(p.rx_packets, n.rx_packets, elapsedSec),
      txPps: rate(p.tx_packets, n.tx_packets, elapsedSec),
      rxDropPs: rate(p.rx_drop, n.rx_drop, elapsedSec),
      txDropPs: rate(p.tx_drop, n.tx_drop, elapsedSec),
      rxErrPs: rate(p.rx_errors, n.rx_errors, elapsedSec),
      txErrPs: rate(p.tx_errors, n.tx_errors, elapsedSec),
    };
  });

  return { cpuPercent: cpuPercent(prev, cur, elapsedSec), disks, nics };
}

export function createBuffer(max = 120) {
  let items = [];
  return {
    push(sample) {
      items.push(sample);
      if (items.length > max) items = items.slice(items.length - max);
    },
    points() {
      return items.slice();
    },
  };
}

// Diagnostics disks carry no device name. Prometheus lags the live counters, so a device's cumulative total is
// <= the live total of its disk and at most `maxLagBytes[index]` below it (the I/O expected during the lag; no
// window means any lower total qualifies). A disk is labelled only when it has exactly one candidate device and
// no other disk has that device as a candidate. Anything else (ties, equal zero totals, overlapping windows) is
// ambiguous and stays `Disk N`, so a disk is never labelled with a device it was not matched to.
export function matchDisks(liveDisks, promTotals, maxLagBytes = []) {
  const live = Array.isArray(liveDisks) ? liveDisks : [];
  const prom = Array.isArray(promTotals) ? promTotals : [];
  const lags = Array.isArray(maxLagBytes) ? maxLagBytes : [];
  const totalOf = (r, w) => (num(r) || 0) + (num(w) || 0);
  const promTotal = prom.map((p) => (p && p.device ? totalOf(p.readBytes, p.writeBytes) : null));
  const candidates = live.map((d, index) => {
    const liveTotal = totalOf(d && d.read_bytes, d && d.write_bytes);
    const lag = num(lags[index]);
    const window = lag === null ? Infinity : Math.max(0, lag);
    const out = [];
    promTotal.forEach((total, i) => {
      if (total !== null && total <= liveTotal && liveTotal - total <= window) out.push(i);
    });
    return out;
  });
  const claims = new Map();
  candidates.forEach((list) => list.forEach((i) => claims.set(i, (claims.get(i) || 0) + 1)));
  return candidates.map((list, index) =>
    list.length === 1 && claims.get(list[0]) === 1 ? prom[list[0]].device : `Disk ${index + 1}`
  );
}

// Per-disk lag windows for matchDisks: the peak read+write byte rate seen in the live points times `lagSec`
// (how far Prometheus may trail the live counters), plus `floorBytes` for I/O the 5 s samples did not see.
export function diskLagWindows(points, diskCount, lagSec, floorBytes = 0) {
  const peaks = new Array(Math.max(0, diskCount || 0)).fill(0);
  (Array.isArray(points) ? points : []).forEach((p) =>
    (p && Array.isArray(p.disks) ? p.disks : []).forEach((d) => {
      if (!d || !(d.index >= 0) || d.index >= peaks.length) return;
      const r = (num(d.readBps) || 0) + (num(d.writeBps) || 0);
      if (r > peaks[d.index]) peaks[d.index] = r;
    })
  );
  return peaks.map((peak) => floorBytes + peak * lagSec);
}

// NIC label `name (ip, network)` from the matched Neutron port. The network name comes from the server's
// `addresses` (keyed by network name, entries carry the MAC), else the port's network_id. `fallback` (MAC or tap
// device) is used only when no port matched.
export function nicLabel(port, addresses, fallback) {
  if (!port) return fallback;
  const ip = (Array.isArray(port.fixed_ips) && port.fixed_ips[0] && port.fixed_ips[0].ip_address) || null;
  const mac = String(port.mac_address || '').toLowerCase();
  let network = null;
  if (mac && addresses && typeof addresses === 'object') {
    network =
      Object.keys(addresses).find((net) =>
        (Array.isArray(addresses[net]) ? addresses[net] : []).some(
          (a) => a && String(a['OS-EXT-IPS-MAC:mac_addr'] || '').toLowerCase() === mac
        )
      ) || null;
  }
  network = network || port.network_id || null;
  const head = port.name || ip || port.id || fallback;
  const extras = [port.name ? ip : null, network].filter(Boolean);
  return extras.length ? `${head} (${extras.join(', ')})` : head;
}

export function portForTap(ports, tapDevice) {
  if (!Array.isArray(ports) || typeof tapDevice !== 'string' || !tapDevice.startsWith('tap')) return null;
  const prefix = tapDevice.slice(3);
  if (!prefix) return null;
  return ports.find((p) => p && typeof p.id === 'string' && p.id.startsWith(prefix)) || null;
}

export function portForMac(ports, mac) {
  if (!Array.isArray(ports) || !mac) return null;
  const key = String(mac).toLowerCase();
  return ports.find((p) => p && String(p.mac_address || '').toLowerCase() === key) || null;
}
