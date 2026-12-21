/**
 * Interface telemetry helpers for the Packet Probe: reads Nova diagnostics nic_details counters and formats
 * rates with an adaptive unit (an idle VM moves a few Kbps, which a fixed "x.xx Mbps" rounds down to 0).
 */

/** Cumulative counters of one NIC from Nova diagnostics (microversion >= 2.48); null when absent */
export const nicCounters = (nic) => {
  const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    rxBytes: num(nic?.rx_octets),
    txBytes: num(nic?.tx_octets),
    rxPackets: num(nic?.rx_packets),
    txPackets: num(nic?.tx_packets),
    rxDrop: num(nic?.rx_drop),
    txDrop: num(nic?.tx_drop),
    rxErrors: num(nic?.rx_errors),
    txErrors: num(nic?.tx_errors),
  };
};

/** NIC matching the port MAC, else the first one */
export const pickNic = (diagnostics, mac) => {
  const nics = Array.isArray(diagnostics?.nic_details) ? diagnostics.nic_details : [];
  return nics.find((n) => mac && n.mac_address === mac) || nics[0] || null;
};

/** bits per second between two cumulative byte counters; null without a usable previous sample */
export const bpsBetween = (cur, prev, seconds) => {
  if (cur == null || prev == null || !(seconds > 0.5)) return null;
  // a counter going backwards means the VM rebooted / the NIC was re-plugged
  if (cur < prev) return null;
  return ((cur - prev) * 8) / seconds;
};

/** average bits per second since boot */
export const averageBps = (bytes, uptimeSeconds) =>
  bytes == null || !(uptimeSeconds > 0) ? null : (bytes * 8) / uptimeSeconds;

/** Rx drop ratio in percent */
export const lossPercent = ({ rxDrop, rxPackets }) =>
  rxDrop == null || rxPackets == null || rxPackets + rxDrop === 0 ? null : (rxDrop / (rxPackets + rxDrop)) * 100;

const trim = (n, digits) => String(+n.toFixed(digits));

/** 0 bps, 950 bps, 1.9 Kbps, 12.4 Mbps, 1.25 Gbps */
export const formatRate = (bps) => {
  if (bps == null) return '—';
  if (bps < 1e3) return `${Math.round(bps)} bps`;
  if (bps < 1e6) return `${trim(bps / 1e3, 1)} Kbps`;
  if (bps < 1e9) return `${trim(bps / 1e6, 2)} Mbps`;
  return `${trim(bps / 1e9, 2)} Gbps`;
};

/** 942.6 MiB */
export const formatBytes = (bytes) => {
  if (bytes == null) return '—';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${trim(v, i ? 1 : 0)} ${units[i]}`;
};

/** 6.47M */
export const formatCount = (n) =>
  n == null ? '—' : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(n);
