import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Alert,
  Button,
  DatePicker,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { DownloadOutlined, ReloadOutlined } from '@ant-design/icons';
import { exportCsv } from '@/components/Tables/tableTools';
import { formatTime } from '@/components/ResourcePage';
import { auditApi, isAuditUnavailable } from '@/api/console/audit';
import { neutronApi } from '@/api/network/neutron';
import { novaApi } from '@/api/compute/nova';
import { keystoneApi } from '@/api/identity/keystone';
import { t } from '@/core/i18n';
import { buildEntryQuery, buildPortIndex, entryExportColumns, formatEndpoint, resolveEndpoint } from './helpers';

const PAGE = 100;
const AUTO_MS = 10000;
const EXPORT_PAGE = 500;
const EXPORT_MAX = 20000;
const EMPTY_FILTERS = { verdict: '', direction: '', ip: '', port: null, range: null };

/** filters as the API wants them: the time range becomes from / to (ISO) */
const toQuery = ({ range, ...f }) => ({
  ...f,
  from: range?.[0] ? range[0].toISOString() : undefined,
  to: range?.[1] ? range[1].toISOString() : undefined,
});
const VERDICT_COLOR = { allow: 'green', drop: 'red', reject: 'orange' };
const EMPTY = { entries: [], total: 0, has_more: false, next_before: null, key: null };
const KIND_LABEL = { vm: 'Instance', router: 'Router', dhcp: 'Network', lb: 'Load Balancer', port: 'Port' };

const settledList = (p, key) => p.then((r) => r?.[key] || []).catch(() => []);

/** Every port, instance, router, network and project, to name the two ends of a packet */
const loadPortIndex = async () => {
  const [ports, servers, routers, networks, projects] = await Promise.all([
    settledList(neutronApi.listPorts(), 'ports'),
    settledList(novaApi.listServers({ all_tenants: 1 }), 'servers'),
    settledList(neutronApi.listRouters(), 'routers'),
    settledList(neutronApi.listNetworks(), 'networks'),
    settledList(keystoneApi.listProjects(), 'projects'),
  ]);
  return buildPortIndex({ ports, servers, routers, networks, projects });
};

function Endpoint({ ip, port, mac, index }) {
  const owner = resolveEndpoint(index, mac, ip);
  return (
    <div>
      <div>{formatEndpoint(ip, port)}</div>
      {owner ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {owner.via ? `${t('via')} ` : ''}
          {t(KIND_LABEL[owner.kind])} <Link to={owner.link}>{owner.name}</Link>
          {owner.project_name ? ` · ${owner.project_name}` : ''}
          {owner.network_name && !owner.via ? ` · ${owner.network_name}` : ''}
        </Typography.Text>
      ) : (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('Outside the cloud or unknown')}
        </Typography.Text>
      )}
    </div>
  );
}

const columns = (index) => [
  { title: t('Time'), dataIndex: 'ts', width: 180, render: (v) => formatTime(v) },
  { title: t('Compute Host'), dataIndex: 'host', width: 150, render: (v) => v || '-' },
  {
    title: t('Verdict'),
    dataIndex: 'verdict',
    width: 90,
    render: (v) => <Tag color={VERDICT_COLOR[v] || 'default'}>{v}</Tag>,
  },
  {
    title: t('Direction'),
    dataIndex: 'direction',
    width: 120,
    render: (v) => (v === 'to-lport' ? t('Ingress') : v === 'from-lport' ? t('Egress') : v || '-'),
  },
  { title: t('Protocol'), dataIndex: 'protocol', width: 90 },
  {
    title: t('Source'),
    key: 'src',
    render: (_, r) => <Endpoint ip={r.src_ip} port={r.src_port} mac={r.src_mac} index={index} />,
  },
  {
    title: t('Destination'),
    key: 'dst',
    render: (_, r) => <Endpoint ip={r.dst_ip} port={r.dst_port} mac={r.dst_mac} index={index} />,
  },
  {
    title: t('Detail'),
    key: 'extra',
    render: (_, r) => {
      if (r.tcp_flags) return `TCP ${r.tcp_flags}`;
      if (r.icmp_type !== null && r.icmp_type !== undefined) return `ICMP ${r.icmp_type}/${r.icmp_code ?? '-'}`;
      return '-';
    },
  },
];

/**
 * Packets logged by one network log object. ML2/OVN writes them to ovn-controller.log on each compute;
 * audit-proxy searches the central log store for them (the browser never talks to it).
 */
export default function NetworkLogEntries({ logId }) {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(filters);
  const [data, setData] = useState(EMPTY);
  const [index, setIndex] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [auto, setAuto] = useState(false);
  const seq = useRef(0);
  const queryKey = useMemo(() => JSON.stringify(applied), [applied]);

  const loadIndex = useCallback(() => {
    loadPortIndex().then(setIndex);
  }, []);
  useEffect(() => {
    loadIndex();
  }, [loadIndex]);

  const load = useCallback(
    async (more = false) => {
      // "load more" only continues the list of the filters it was built with
      if (more && (data.key !== queryKey || !data.next_before)) return;
      const my = ++seq.current;
      setLoading(true);
      try {
        const res = await auditApi.listNetworkLogEntries(
          logId,
          buildEntryQuery({ ...toQuery(applied), limit: PAGE, before: more ? data.next_before : undefined })
        );
        if (my !== seq.current) return;
        setError(null);
        setData((prev) =>
          more && prev.key === queryKey
            ? { ...res, key: queryKey, entries: [...prev.entries, ...res.entries] }
            : { ...res, key: queryKey }
        );
      } catch (e) {
        if (my !== seq.current) return;
        setError(
          isAuditUnavailable(e)
            ? t(
                'Log entries are not available: the log search service (audit-proxy) or the central log store cannot be reached.'
              )
            : e?.message || t('Failed to load log entries')
        );
      } finally {
        if (my === seq.current) setLoading(false);
      }
    },
    // data.next_before is read only for "load more"; a new filter set restarts from the newest entry
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logId, applied, queryKey, data.key, data.next_before]
  );

  useEffect(() => {
    load(false);
    // reload when the log or the applied filters change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logId, applied]);

  useEffect(() => {
    if (!auto) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load(false);
    }, AUTO_MS);
    return () => clearInterval(timer);
  }, [auto, load]);

  const set = (k) => (v) => setFilters((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));
  const apply = () => {
    setData(EMPTY);
    setApplied({ ...filters });
  };
  const reset = () => {
    setFilters(EMPTY_FILTERS);
    setData(EMPTY);
    setApplied(EMPTY_FILTERS);
  };

  const [exporting, setExporting] = useState(false);
  /** every entry of the applied filters, page by page (newest first), as a CSV that Excel opens directly */
  const exportAll = async () => {
    const key = 'network-log-export';
    setExporting(true);
    try {
      const rows = [];
      let before;
      let total = 0;
      do {
        // eslint-disable-next-line no-await-in-loop
        const res = await auditApi.listNetworkLogEntries(
          logId,
          buildEntryQuery({ ...toQuery(applied), limit: EXPORT_PAGE, before })
        );
        rows.push(...res.entries);
        total = res.total;
        before = res.has_more ? res.next_before : null;
        message.loading({ key, content: t('Exporting { count } entries...', { count: rows.length }), duration: 0 });
      } while (before && rows.length < EXPORT_MAX);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      exportCsv(entryExportColumns(index, formatTime), rows, `network-log-${String(logId).slice(0, 8)}-${stamp}.csv`);
      message.success({
        key,
        content:
          before && rows.length >= EXPORT_MAX
            ? t('Exported the newest { count } of { total } entries. Narrow the time range to export the rest.', {
                count: rows.length,
                total,
              })
            : t('Exported { count } entries', { count: rows.length }),
      });
    } catch (e) {
      message.error({ key, content: e?.message || t('Failed to load log entries') });
    } finally {
      setExporting(false);
    }
  };

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Alert
        type="info"
        showIcon
        message={t(
          'On ML2/OVN one ACL drops the traffic of every security group, so each enabled log object that logs DROP or ALL events also records the dropped packets of other security groups. Filter by IP to follow one instance. At most 100 packets per second are logged on each compute host.'
        )}
      />
      <Space wrap>
        <Select
          style={{ width: 140 }}
          value={filters.verdict}
          onChange={set('verdict')}
          options={[
            { value: '', label: t('All verdicts') },
            { value: 'allow', label: 'allow' },
            { value: 'drop', label: 'drop' },
          ]}
        />
        <Select
          style={{ width: 150 }}
          value={filters.direction}
          onChange={set('direction')}
          options={[
            { value: '', label: t('All directions') },
            { value: 'to-lport', label: t('Ingress') },
            { value: 'from-lport', label: t('Egress') },
          ]}
        />
        <Input
          style={{ width: 200 }}
          allowClear
          placeholder={t('IP Address')}
          value={filters.ip}
          onChange={set('ip')}
          onPressEnter={apply}
        />
        <InputNumber
          style={{ width: 120 }}
          min={0}
          max={65535}
          precision={0}
          placeholder={t('Port')}
          value={filters.port}
          onChange={set('port')}
          onPressEnter={apply}
        />
        <DatePicker.RangePicker
          showTime
          allowEmpty={[true, true]}
          value={filters.range}
          onChange={set('range')}
          placeholder={[t('Start Time'), t('End Time')]}
        />
        <Button type="primary" onClick={apply}>
          {t('Search')}
        </Button>
        <Button onClick={reset}>{t('Reset')}</Button>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => {
            loadIndex();
            load(false);
          }}
          loading={loading}
        >
          {t('Refresh')}
        </Button>
        <Button icon={<DownloadOutlined />} onClick={exportAll} loading={exporting}>
          {t('Export to Excel')}
        </Button>
        <Space size={6}>
          <Switch size="small" checked={auto} onChange={setAuto} />
          <Typography.Text>{t('Auto refresh (10 s)')}</Typography.Text>
        </Space>
      </Space>
      {error && <Alert type="error" showIcon message={error} />}
      <Typography.Text type="secondary">
        {t('{ shown } of { total } entries', {
          shown: data.entries.length,
          total: `${data.total}${data.total_is_lower_bound ? '+' : ''}`,
        })}
      </Typography.Text>
      <Table
        rowKey="id"
        size="small"
        loading={loading && !data.entries.length}
        columns={columns(index)}
        dataSource={data.entries}
        pagination={false}
        scroll={{ x: 1000 }}
      />
      {data.has_more && (
        <Button block onClick={() => load(true)} loading={loading} disabled={loading}>
          {t('Load more')}
        </Button>
      )}
    </Space>
  );
}
