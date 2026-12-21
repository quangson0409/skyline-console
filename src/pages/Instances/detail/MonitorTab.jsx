/**
 * Instance detail "Monitor" tab.
 *
 * - Live (5 s): CPU, disk and NIC rates from Nova server diagnostics (useVmLiveMetrics), memory from Prometheus every
 *   60 s. A 403 or repeated failures switch the tab to Prometheus at 60 s; a 409 means the VM is not running.
 * - History (1h / 6h / 24h / 7d): Prometheus query_range.
 *
 * Mounted only while the tab is active (InstanceDetail), so nothing polls in the background.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Empty,
  Row,
  Segmented,
  Space,
  Spin,
  Statistic,
  Table,
  Typography,
} from 'antd';
import { CaretRightOutlined, PauseOutlined } from '@ant-design/icons';
import { t } from '@/core/i18n';
import { monitorApi } from '@/api/console/monitor';
import { LineChart } from '@/components/charts';
import { defaultFormat } from '@/components/charts/LineChart';
import { resultOf } from '@/components/charts/format';
import { useVmLiveMetrics } from '@/hooks/useVmLiveMetrics';
import { createPoller } from '@/utils/poller';
import { createBuffer, diskLagWindows, matchDisks, nicLabel, portForMac, portForTap } from '@/utils/vmMetrics';
import { HISTORY_RANGES, isUuid, vmQueries } from '@/utils/vmPromql';

const LIVE = 'live';
const PROM_INTERVAL_MS = 60000;
const BUFFER_SIZE = 120;
const LIVE_SPAN_MS = 10 * 60 * 1000;
// How far the Prometheus disk totals may trail the live counters: one 60 s refresh plus a scrape interval.
const DISK_LAG_SEC = 120;
const DISK_LAG_FLOOR_BYTES = 1024 * 1024;
const DISK_TOTAL_KEYS = ['diskReadTotal', 'diskWriteTotal'];

const MEM_KEYS = ['memUsedPercent', 'memUsableBytes', 'memMaxBytes', 'memUsageBytesFallback', 'memMaxBytesFallback'];
const DISK_FIELDS = {
  diskReadBps: 'readBps',
  diskWriteBps: 'writeBps',
  diskReadIops: 'readIops',
  diskWriteIops: 'writeIops',
};
const NIC_FIELDS = {
  netRxBps: 'rxBps',
  netTxBps: 'txBps',
  netRxPps: 'rxPps',
  netTxPps: 'txPps',
  netRxDropPs: 'rxDropPs',
  netTxDropPs: 'txDropPs',
  netRxErrPs: 'rxErrPs',
  netTxErrPs: 'txErrPs',
};
const DEVICE_KEYS = ['cpuPercent', ...Object.keys(DISK_FIELDS), ...Object.keys(NIC_FIELDS)];

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const scale = (v, base, units) => {
  if (!isNum(v)) return '-';
  let n = Math.abs(v);
  let i = 0;
  while (n >= base && i < units.length - 1) {
    n /= base;
    i += 1;
  }
  const digits = n >= 100 ? 0 : n >= 10 ? 1 : 2;
  return `${v < 0 ? '-' : ''}${Number(n.toFixed(digits))} ${units[i]}`;
};
const fmtBytes = (v) => scale(v, 1024, ['B', 'KiB', 'MiB', 'GiB', 'TiB']);
const fmtByteRate = (v) => scale(v, 1000, ['B/s', 'KB/s', 'MB/s', 'GB/s']);
const fmtBitRate = (v) => scale(v, 1000, ['bps', 'Kbps', 'Mbps', 'Gbps']);
const fmtPercent = (v) => (isNum(v) ? `${Number(v.toFixed(1))}%` : '-');
const fmtPerSec = (v) => (isNum(v) ? `${defaultFormat(v)}/s` : '-');

/* ------------------------------------------------------------------ */
/* Data shaping                                                        */
/* ------------------------------------------------------------------ */
/** Makes duplicate labels unique by appending the device key. */
const dedupeLabels = (entries) => {
  const counts = new Map();
  entries.forEach((e) => counts.set(e.label, (counts.get(e.label) || 0) + 1));
  return entries.map((e) => (counts.get(e.label) > 1 ? { ...e, label: `${e.label} (${e.key})` } : e));
};

/** Memory figures from the raw Prometheus memory values of one timestamp. */
const memoryOf = (mem = {}) => {
  const max = isNum(mem.memMaxBytes)
    ? mem.memMaxBytes
    : isNum(mem.memMaxBytesFallback)
      ? mem.memMaxBytesFallback
      : null;
  let used = null;
  if (isNum(max) && isNum(mem.memUsableBytes)) used = Math.max(0, max - mem.memUsableBytes);
  else if (isNum(mem.memUsageBytesFallback)) used = mem.memUsageBytesFallback;
  let percent = isNum(mem.memUsedPercent) ? mem.memUsedPercent : null;
  if (percent === null && isNum(used) && max) percent = (used / max) * 100;
  return { used, max, percent };
};

/**
 * Prometheus results (instant or range) to snapshots `{ t, cpuPercent, mem, disks, nics }`, one per timestamp.
 * The same key and device seen twice overwrites, it never adds up, so a doubled series cannot double a number.
 * `instantT` stamps every instant sample with one time: each /query call is evaluated at its own "now", and one
 * poll must stay one snapshot.
 */
const promToSnapshots = (results, ports, addresses, instantT = null) => {
  const byT = new Map();
  const snap = (x) => {
    if (!byT.has(x)) byT.set(x, { t: x, cpuPercent: null, mem: {}, disks: new Map(), nics: new Map() });
    return byT.get(x);
  };
  Object.entries(results).forEach(([key, list]) => {
    list.forEach((r, i) => {
      // Prometheus puts a matrix under `values`; the Skyline query_range proxy returns the same [ts, v] pairs under
      // `value`, so a nested array there is a range result, and a flat [ts, v] is an instant sample.
      const isRange = Array.isArray(r.values) || (Array.isArray(r.value) && Array.isArray(r.value[0]));
      const samples = Array.isArray(r.values)
        ? r.values
        : Array.isArray(r.value)
          ? isRange
            ? r.value
            : [r.value]
          : [];
      const device = r.metric?.target_device || '';
      samples.forEach(([x, raw]) => {
        const y = parseFloat(raw);
        if (!Number.isFinite(y)) return;
        const s = snap(instantT !== null && !isRange ? instantT : Number(x));
        if (key === 'cpuPercent') s.cpuPercent = Math.min(100, Math.max(0, y));
        else if (MEM_KEYS.includes(key)) s.mem[key] = y;
        else if (DISK_FIELDS[key]) {
          const dk = device || `Disk ${i + 1}`;
          if (!s.disks.has(dk)) s.disks.set(dk, { key: dk, label: dk });
          s.disks.get(dk)[DISK_FIELDS[key]] = y;
        } else if (NIC_FIELDS[key]) {
          const nk = device || `NIC ${i + 1}`;
          if (!s.nics.has(nk)) s.nics.set(nk, { key: nk, label: nicLabel(portForTap(ports, nk), addresses, nk) });
          s.nics.get(nk)[NIC_FIELDS[key]] = y;
        }
      });
    });
  });
  const byKey = (a, b) => String(a.key).localeCompare(String(b.key));
  return [...byT.values()]
    .sort((a, b) => a.t - b.t)
    .map((s) => ({
      ...s,
      disks: [...s.disks.values()].sort(byKey),
      nics: dedupeLabels([...s.nics.values()].sort(byKey)),
    }));
};

/** Live diagnostics points to the same snapshot shape. */
const liveToSnapshots = (points, diskLabels, ports, addresses) =>
  points.map((p) => ({
    t: p.t,
    cpuPercent: p.cpuPercent,
    mem: {},
    disks: (p.disks || []).map((d) => ({ ...d, key: d.index, label: diskLabels[d.index] || `Disk ${d.index + 1}` })),
    nics: dedupeLabels(
      (p.nics || []).map((n) => ({
        ...n,
        key: n.mac,
        label: nicLabel(portForMac(ports, n.mac), addresses, n.mac || '-'),
      }))
    ),
  }));

const chartsOf = (snapshots) => {
  const out = { cpu: [], mem: [], diskBps: [], diskIops: [], netBps: [], netPps: [] };
  const add = (arr, type, x, y) => {
    if (isNum(y)) arr.push({ type, x, y });
  };
  snapshots.forEach((s) => {
    add(out.cpu, t('CPU %'), s.t, s.cpuPercent);
    const m = memoryOf(s.mem);
    add(out.mem, t('Used'), s.t, m.used);
    add(out.mem, t('Total'), s.t, m.max);
    s.disks.forEach((d) => {
      add(out.diskBps, `${d.label} ${t('Read')}`, s.t, d.readBps);
      add(out.diskBps, `${d.label} ${t('Write')}`, s.t, d.writeBps);
      add(out.diskIops, `${d.label} ${t('Read')}`, s.t, d.readIops);
      add(out.diskIops, `${d.label} ${t('Write')}`, s.t, d.writeIops);
    });
    s.nics.forEach((n) => {
      add(out.netBps, `${n.label} ↓`, s.t, n.rxBps);
      add(out.netBps, `${n.label} ↑`, s.t, n.txBps);
      add(out.netPps, `${n.label} ↓`, s.t, n.rxPps);
      add(out.netPps, `${n.label} ↑`, s.t, n.txPps);
    });
  });
  return out;
};

const sumOf = (list, field) => {
  const vals = list.map((x) => x[field]).filter(isNum);
  return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
};

/** Last snapshot that carries a value for `pick`. */
const lastWith = (snapshots, pick) => {
  for (let i = snapshots.length - 1; i >= 0; i -= 1) if (pick(snapshots[i])) return snapshots[i];
  return null;
};

/** Runs the given PromQL keys in parallel; a failed key yields []. Throws only when every key failed. */
const fetchKeys = async (queries, keys, request) => {
  const settled = await Promise.allSettled(keys.map((k) => request(queries[k])));
  if (settled.length && settled.every((s) => s.status === 'rejected')) throw settled[0].reason;
  return Object.fromEntries(
    keys.map((k, i) => [k, settled[i].status === 'fulfilled' ? resultOf(settled[i].value) : []])
  );
};

/** Prometheus instant totals to `[{ device, readBytes, writeBytes }]` for matchDisks. */
const diskTotalsOf = (res) => {
  const map = new Map();
  const put = (list, field) =>
    (list || []).forEach((r) => {
      const device = r.metric?.target_device;
      const v = parseFloat(r.value?.[1]);
      if (!device || !Number.isFinite(v)) return;
      if (!map.has(device)) map.set(device, { device, readBytes: 0, writeBytes: 0 });
      map.get(device)[field] = v;
    });
  put(res.diskReadTotal, 'readBytes');
  put(res.diskWriteTotal, 'writeBytes');
  return [...map.values()];
};

/* ------------------------------------------------------------------ */
/* View                                                                */
/* ------------------------------------------------------------------ */
const StatCard = ({ title, value, caption }) => (
  <Card size="small" style={{ height: '100%' }}>
    <Statistic title={title} value={value} valueStyle={{ fontSize: 20 }} />
    {caption ? (
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {caption}
      </Typography.Text>
    ) : null}
  </Card>
);

const ChartCard = ({ title, data, yFormatter, spanMs }) => (
  <Col xs={24} lg={12}>
    <Card size="small" title={title}>
      <LineChart data={data} height={220} yFormatter={yFormatter} spanMs={spanMs} />
    </Card>
  </Col>
);

export default function MonitorTab({ item, ports = [] }) {
  const uuid = item?.id;
  const valid = isUuid(uuid);
  const running = item?.status === 'ACTIVE';
  const [range, setRange] = useState(() => (running ? LIVE : '1h'));
  const [paused, setPaused] = useState(false);
  const isLive = range === LIVE;

  const queries = useMemo(() => (valid ? vmQueries(uuid) : null), [valid, uuid]);

  const live = useVmLiveMetrics({ serverId: valid ? uuid : null, enabled: isLive && !paused && running && valid });
  const notRunning = isLive && (!running || live.mode === 'stopped');
  const fallback = isLive && !notRunning && live.mode === 'fallback';

  // Prometheus totals per target_device, refreshed on every 60 s poll, to label the nameless diagnostics disks.
  const [diskTotals, setDiskTotals] = useState([]);
  useEffect(() => setDiskTotals([]), [uuid]);
  const addresses = item?.addresses;

  // Live range: memory (and, in fallback, everything) from Prometheus /query every 60 s.
  const promBufferRef = useRef({ uuid: null, buffer: null });
  if (promBufferRef.current.uuid !== uuid) promBufferRef.current = { uuid, buffer: createBuffer(BUFFER_SIZE) };
  const [promPoints, setPromPoints] = useState([]);
  useEffect(() => setPromPoints([]), [uuid]);
  useEffect(() => {
    if (!queries || !isLive || paused || notRunning) return undefined;
    const buffer = promBufferRef.current.buffer;
    const keys = fallback ? [...MEM_KEYS, ...DEVICE_KEYS] : [...MEM_KEYS, ...DISK_TOTAL_KEYS];
    const poller = createPoller({
      intervalMs: PROM_INTERVAL_MS,
      paused: () => typeof document !== 'undefined' && document.hidden === true,
      run: () => fetchKeys(queries, keys, monitorApi.query),
      onResult: (res) => {
        if (!fallback) setDiskTotals(diskTotalsOf(res));
        promToSnapshots(res, ports, addresses, Math.round(Date.now() / 1000)).forEach((s) => buffer.push(s));
        setPromPoints(buffer.points());
      },
    });
    poller.start();
    return () => poller.stop();
    // ports and addresses only relabel NICs; a new array must not restart the 60 s poll
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queries, isLive, paused, notRunning, fallback]);

  // History ranges.
  const [history, setHistory] = useState({ range: null, results: null, loading: false, error: null });
  useEffect(() => {
    const cfg = HISTORY_RANGES[range];
    if (!queries || !cfg) return undefined;
    let cancelled = false;
    setHistory({ range, results: null, loading: true, error: null });
    const end = Math.floor(Date.now() / 1000);
    const start = end - cfg.seconds;
    fetchKeys(queries, [...MEM_KEYS, ...DEVICE_KEYS], (q) => monitorApi.queryRange(q, start, end, cfg.step))
      .then((results) => !cancelled && setHistory({ range, results, loading: false, error: null }))
      .catch((error) => !cancelled && setHistory({ range, results: null, loading: false, error }));
    return () => {
      cancelled = true;
    };
  }, [queries, range]);

  const diskLabels = useMemo(() => {
    const liveDisks = live.raw?.disk_details;
    const count = Array.isArray(liveDisks) ? liveDisks.length : 0;
    return matchDisks(liveDisks, diskTotals, diskLagWindows(live.points, count, DISK_LAG_SEC, DISK_LAG_FLOOR_BYTES));
  }, [live.raw, live.points, diskTotals]);

  const snapshots = useMemo(() => {
    if (!isLive)
      return history.range === range && history.results ? promToSnapshots(history.results, ports, addresses) : [];
    if (fallback) return promPoints;
    return liveToSnapshots(live.points, diskLabels, ports, addresses);
  }, [isLive, history, range, ports, addresses, fallback, promPoints, live.points, diskLabels]);

  // Memory always comes from Prometheus: the live buffer in live mode, the snapshots otherwise.
  const memSnapshots = isLive ? promPoints : snapshots;

  const charts = useMemo(() => {
    const c = chartsOf(snapshots);
    c.mem = chartsOf(memSnapshots).mem;
    return c;
  }, [snapshots, memSnapshots]);

  const latest = lastWith(snapshots, (s) => isNum(s.cpuPercent) || s.disks.length || s.nics.length);
  const latestMem = memoryOf(lastWith(memSnapshots, (s) => Object.keys(s.mem).length)?.mem);
  const disks = latest?.disks || [];
  const nics = latest?.nics || [];
  const spanMs = isLive ? LIVE_SPAN_MS : HISTORY_RANGES[range].seconds * 1000;

  if (!valid) return <Empty description={t('No data')} />;

  const rangeOptions = [
    {
      value: LIVE,
      label: (
        <Space size={6}>
          <Badge status={isLive && !paused && !fallback && !notRunning ? 'processing' : 'default'} />
          {`${t('Live')} 5s`}
        </Space>
      ),
    },
    ...Object.keys(HISTORY_RANGES).map((k) => ({ value: k, label: k })),
  ];

  const memValue =
    isNum(latestMem.used) || isNum(latestMem.max)
      ? `${fmtBytes(latestMem.used)} / ${fmtBytes(latestMem.max)}${
          isNum(latestMem.percent) ? ` (${fmtPercent(latestMem.percent)})` : ''
        }`
      : '-';

  const nicColumns = [
    { title: t('Interface'), dataIndex: 'label', key: 'label' },
    { title: t('RX drops/s'), dataIndex: 'rxDropPs', key: 'rxDropPs', render: fmtPerSec },
    { title: t('TX drops/s'), dataIndex: 'txDropPs', key: 'txDropPs', render: fmtPerSec },
    { title: t('RX errors/s'), dataIndex: 'rxErrPs', key: 'rxErrPs', render: fmtPerSec },
    { title: t('TX errors/s'), dataIndex: 'txErrPs', key: 'txErrPs', render: fmtPerSec },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
        <Segmented options={rangeOptions} value={range} onChange={setRange} />
        {isLive && !notRunning ? (
          <Button icon={paused ? <CaretRightOutlined /> : <PauseOutlined />} onClick={() => setPaused((p) => !p)}>
            {paused ? t('Resume') : t('Pause')}
          </Button>
        ) : null}
      </div>

      {notRunning ? <Alert type="info" showIcon message={t('VM is not running')} /> : null}
      {fallback ? (
        <Alert type="warning" showIcon message={t('Live (5 s) is not available; showing 60 s data')} />
      ) : null}
      {!isLive && history.error ? <Alert type="error" showIcon message={t('Failed to load monitoring data')} /> : null}

      <Spin spinning={!isLive && history.loading}>
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} xl={6}>
            <StatCard title={t('CPU')} value={fmtPercent(latest?.cpuPercent)} />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <StatCard
              title={t('Memory')}
              value={memValue}
              caption={isLive && !fallback && !notRunning ? t('Updated every 60 s') : null}
            />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <StatCard
              title={t('Disk R/W')}
              value={`${fmtByteRate(sumOf(disks, 'readBps'))} / ${fmtByteRate(sumOf(disks, 'writeBps'))}`}
            />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <StatCard
              title={t('Network')}
              value={`↓ ${fmtBitRate(sumOf(nics, 'rxBps'))} ↑ ${fmtBitRate(sumOf(nics, 'txBps'))}`}
            />
          </Col>

          <ChartCard title={t('CPU %')} data={charts.cpu} yFormatter={fmtPercent} spanMs={spanMs} />
          <ChartCard title={t('Memory Usage')} data={charts.mem} yFormatter={fmtBytes} spanMs={spanMs} />
          <ChartCard title={t('Disk Throughput')} data={charts.diskBps} yFormatter={fmtByteRate} spanMs={spanMs} />
          <ChartCard title={t('Disk IOPS')} data={charts.diskIops} yFormatter={fmtPerSec} spanMs={spanMs} />
          <ChartCard title={t('Network Throughput')} data={charts.netBps} yFormatter={fmtBitRate} spanMs={spanMs} />
          <ChartCard title={t('Network Packets')} data={charts.netPps} yFormatter={fmtPerSec} spanMs={spanMs} />

          <Col span={24}>
            <Card size="small" title={t('Drops and Errors')}>
              <Table
                size="small"
                rowKey="key"
                columns={nicColumns}
                dataSource={nics}
                pagination={false}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('No data')} /> }}
              />
            </Card>
          </Col>
        </Row>
      </Spin>
    </div>
  );
}
