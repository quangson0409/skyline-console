// PromQL builders for the instance Monitor tab.
//
// Every libvirt exporter is scraped by two jobs (libvirt_exporter and watcher_libvirt_metrics), so each selector
// filters job="libvirt_exporter". libvirt_domain_* series carry no instance_id / project_id, and the Skyline
// Prometheus proxy keeps only series whose project_id matches the caller's project for non-admins, so each query is
// joined with libvirt_domain_openstack_info on (domain, compute_host).
//
// Only an instance UUID validated by isUuid() is ever put into a query.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const JOB = 'job="libvirt_exporter"';
const RATE_WINDOW = '5m';

export const HISTORY_RANGES = {
  '1h': { seconds: 3600, step: 15 },
  '6h': { seconds: 21600, step: 60 },
  '24h': { seconds: 86400, step: 300 },
  '7d': { seconds: 604800, step: 1800 },
};

export function isUuid(s) {
  return typeof s === 'string' && UUID_RE.test(s);
}

const sel = (metric) => `${metric}{${JOB}}`;
const rate = (metric) => `rate(${sel(metric)}[${RATE_WINDOW}])`;

// Builds the openstack_info join in one place.
function joinInfo(expr, uuid) {
  return (
    `(${expr}) * on(domain, compute_host) group_left(instance_id, project_id) ` +
    `libvirt_domain_openstack_info{${JOB}, instance_id="${uuid}"}`
  );
}

export function vmQueries(uuid) {
  if (!isUuid(uuid)) throw new Error('invalid instance id');

  const raw = {
    cpuPercent:
      `${rate('libvirt_domain_info_cpu_time_seconds_total')} ` +
      `/ on(domain, compute_host) ${sel('libvirt_domain_info_virtual_cpus')} * 100`,

    memUsedPercent: sel('libvirt_domain_memory_stats_used_percent'),
    memUsableBytes: sel('libvirt_domain_memory_stats_usable_bytes'),
    memMaxBytes: sel('libvirt_domain_memory_stats_maximum_bytes'),
    memUsageBytesFallback: sel('libvirt_domain_info_memory_usage_bytes'),
    memMaxBytesFallback: sel('libvirt_domain_info_maximum_memory_bytes'),

    diskReadBps: rate('libvirt_domain_block_stats_read_bytes_total'),
    diskWriteBps: rate('libvirt_domain_block_stats_write_bytes_total'),
    diskReadIops: rate('libvirt_domain_block_stats_read_requests_total'),
    diskWriteIops: rate('libvirt_domain_block_stats_write_requests_total'),
    diskReadTotal: sel('libvirt_domain_block_stats_read_bytes_total'),
    diskWriteTotal: sel('libvirt_domain_block_stats_write_bytes_total'),

    netRxBps: `${rate('libvirt_domain_interface_stats_receive_bytes_total')} * 8`,
    netTxBps: `${rate('libvirt_domain_interface_stats_transmit_bytes_total')} * 8`,
    netRxPps: rate('libvirt_domain_interface_stats_receive_packets_total'),
    netTxPps: rate('libvirt_domain_interface_stats_transmit_packets_total'),
    netRxDropPs: rate('libvirt_domain_interface_stats_receive_drops_total'),
    netTxDropPs: rate('libvirt_domain_interface_stats_transmit_drops_total'),
    netRxErrPs: rate('libvirt_domain_interface_stats_receive_errors_total'),
    netTxErrPs: rate('libvirt_domain_interface_stats_transmit_errors_total'),
  };

  return Object.fromEntries(Object.entries(raw).map(([key, expr]) => [key, joinInfo(expr, uuid)]));
}
