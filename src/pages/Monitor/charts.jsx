import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Breadcrumb, Button, Card, DatePicker, Empty, Modal, Radio, Select, Space, Spin, Tooltip, theme } from 'antd';
import { ExpandAltOutlined, SyncOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useTranslation } from '@/core/i18n';
import { LineChart, useSeriesColors } from '@/components/charts';
import { defaultFormat, niceMax, useWidth } from '@/components/charts/LineChart';
import { devicesOf, fetchMetric, getIntervals, getRange, handleResponses, reportPrometheusError } from './lib';

/**
 * Lightweight SVG charts + Monitor Center building blocks
 * (replaces legacy bizcharts based components/PrometheusChart; no extra dependency).
 */

export { LineChart, useSeriesColors };

/** Vertical bar chart. data = [{ x: label, y }] */
export function BarChart({ data = [], height = 200, yFormatter = defaultFormat }) {
  const { token } = theme.useToken();
  const colors = useSeriesColors();
  const [ref, width] = useWidth();
  if (!data.length) {
    return (
      <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
      </div>
    );
  }
  const pad = { l: 56, r: 8, t: 10, b: 30 };
  const w = Math.max(width, 120);
  const innerW = w - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const maxY = niceMax(Math.max(0, ...data.map((d) => d.y || 0)));
  const band = innerW / data.length;
  const barW = Math.min(28, band * 0.6);
  const sy = (y) => pad.t + innerH - (y / maxY) * innerH;
  return (
    <div ref={ref} style={{ width: '100%' }}>
      <svg width={w} height={height} role="img">
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={w - pad.r} y1={sy(f * maxY)} y2={sy(f * maxY)} stroke={token.colorBorderSecondary} />
            <text x={pad.l - 6} y={sy(f * maxY) + 4} fontSize={10} textAnchor="end" fill={token.colorTextTertiary}>
              {yFormatter(f * maxY)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = pad.l + band * i + (band - barW) / 2;
          const h = Math.max(1, sy(0) - sy(d.y || 0));
          return (
            <g key={`${d.x}-${i}`}>
              <Tooltip title={`${d.x}: ${yFormatter(d.y)}`}>
                <path
                  d={`M${x},${sy(0)} L${x},${sy(0) - h + 4} Q${x},${sy(0) - h} ${x + 4},${sy(0) - h} L${x + barW - 4},${sy(0) - h} Q${x + barW},${sy(0) - h} ${x + barW},${sy(0) - h + 4} L${x + barW},${sy(0)} Z`}
                  fill={colors[0]}
                />
              </Tooltip>
              <text x={x + barW / 2} y={height - 12} fontSize={10} textAnchor="middle" fill={token.colorTextTertiary}>
                {String(d.x).length > 16 ? `${String(d.x).slice(0, 15)}…` : d.x}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Donut with legend on the right (legacy CircleWithRightLegend). data = [{ type, value }] */
export function DonutChart({ data = [], height = 160, colorMap = {} }) {
  const { token } = theme.useToken();
  const colors = useSeriesColors();
  const total = data.reduce((a, b) => a + (Number(b.value) || 0), 0);
  const size = height;
  const r = size / 2 - 8;
  const inner = r * 0.72;
  const cx = size / 2;
  const cy = size / 2;
  let acc = 0;
  const arcs = data.map((d, i) => {
    const v = Number(d.value) || 0;
    const start = total ? (acc / total) * Math.PI * 2 : 0;
    acc += v;
    const end = total ? (acc / total) * Math.PI * 2 : 0;
    return { ...d, start, end, color: colorMap[d.type] || colors[i % colors.length] };
  });
  const arcPath = (s, e) => {
    if (e - s >= Math.PI * 2 - 1e-6) e = s + Math.PI * 2 - 1e-4;
    const p = (ang, rad) => [cx + rad * Math.sin(ang), cy - rad * Math.cos(ang)];
    const [x1, y1] = p(s, r);
    const [x2, y2] = p(e, r);
    const [x3, y3] = p(e, inner);
    const [x4, y4] = p(s, inner);
    const large = e - s > Math.PI ? 1 : 0;
    return `M${x1},${y1} A${r},${r} 0 ${large} 1 ${x2},${y2} L${x3},${y3} A${inner},${inner} 0 ${large} 0 ${x4},${y4} Z`;
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
      <svg width={size} height={size} role="img">
        {total === 0 ? (
          <circle
            cx={cx}
            cy={cy}
            r={(r + inner) / 2}
            fill="none"
            stroke={token.colorBorderSecondary}
            strokeWidth={r - inner}
          />
        ) : null}
        {arcs
          .filter((a) => a.end > a.start)
          .map((a) => (
            <Tooltip key={a.type} title={`${a.type}: ${a.value}`}>
              <path d={arcPath(a.start, a.end)} fill={a.color} stroke={token.colorBgContainer} strokeWidth={2} />
            </Tooltip>
          ))}
        <text
          x={cx}
          y={cy + 8}
          textAnchor="middle"
          fontSize={Math.max(16, size / 6)}
          fontWeight={600}
          fill={token.colorText}
        >
          {Number(total.toFixed(2))}
        </text>
      </svg>
      <div style={{ fontSize: 13 }}>
        {arcs.map((a) => (
          <div key={a.type} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: a.color }} />
            <span style={{ minWidth: 60 }}>{a.type}</span>
            <b>{a.value}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Monitor context, page layout & toolbar                              */
/* ------------------------------------------------------------------ */
export const MonitorContext = createContext({ range: getRange(0), interval: 10, node: undefined, refreshKey: 0 });

export const useMonitor = () => useContext(MonitorContext);

/**
 * Port of legacy PrometheusChart/component/BaseContent: refresh button, time range
 * (last hour/day/7 days/2 weeks/custom), interval select and node select.
 */
/** Legacy BaseContent time range controls: presets, custom range and interval */
export function RangeControls({ groupIndex, onGroupChange, range, onRangeChange, interval, onIntervalChange }) {
  const { t } = useTranslation();
  const intervals = getIntervals(range);
  return (
    <>
      <Radio.Group
        value={groupIndex}
        onChange={(e) => {
          onGroupChange(e.target.value);
          onRangeChange(getRange(e.target.value));
        }}
      >
        <Radio.Button value={0}>{t('Last Hour')}</Radio.Button>
        <Radio.Button value={1}>{t('Last Day')}</Radio.Button>
        <Radio.Button value={2}>{t('Last 7 Days')}</Radio.Button>
        <Radio.Button value={3}>{t('Last 2 Weeks')}</Radio.Button>
      </Radio.Group>
      <DatePicker.RangePicker
        showTime
        allowClear={false}
        value={[dayjs(range[0]), dayjs(range[1])]}
        disabledDate={(d) => d && d.isAfter(dayjs().endOf('day'))}
        onChange={(dates) => {
          if (!dates || !dates[0] || !dates[1]) return;
          onGroupChange(4);
          onRangeChange([dates[0].valueOf(), dates[1].valueOf()]);
        }}
      />
      <span>
        {t('Time Interval: ')}
        <Select
          value={interval}
          style={{ width: 110, marginLeft: 6 }}
          onChange={onIntervalChange}
          options={intervals.map((d) => ({ value: d.value, label: d.text }))}
        />
      </span>
    </>
  );
}

/**
 * Legacy ChartCard full screen modal: the chart gets its own range / interval selectors
 * (initialised from the page) so it can be explored without touching the page.
 */
function ChartModalContent({ ctx, chartProps }) {
  const { t } = useTranslation();
  const [groupIndex, setGroupIndex] = useState(ctx.groupIndex ?? 4);
  const [range, setRange] = useState(ctx.range);
  const [interval, setIntervalValue] = useState(ctx.interval);
  const [refreshKey, setRefreshKey] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setIntervalValue(getIntervals(range)[0].value);
  }, [range]);
  const value = useMemo(
    () => ({ ...ctx, range, interval, groupIndex, refreshKey: `${ctx.refreshKey}-${refreshKey}` }),
    [ctx, range, interval, groupIndex, refreshKey]
  );
  return (
    <MonitorContext.Provider value={value}>
      <Space wrap size={[12, 8]} style={{ marginBottom: 12 }} className="monitor-modal-range">
        <Tooltip title={t('Refresh')}>
          <Button
            icon={<SyncOutlined />}
            onClick={() => {
              if (groupIndex !== 4) setRange(getRange(groupIndex));
              setRefreshKey((k) => k + 1);
            }}
          />
        </Tooltip>
        <RangeControls
          groupIndex={groupIndex}
          onGroupChange={setGroupIndex}
          range={range}
          onRangeChange={setRange}
          interval={interval}
          onIntervalChange={setIntervalValue}
        />
      </Space>
      <ChartCard {...chartProps} height={420} isModal />
    </MonitorContext.Provider>
  );
}

export function MonitorPanel({
  renderTimeRangeSelect = true,
  renderNodeSelect = true,
  fetchNodes,
  nodeKey = 'instance',
  children,
}) {
  const { t } = useTranslation();
  const [groupIndex, setGroupIndex] = useState(0);
  const [range, setRange] = useState(() => getRange(0));
  const intervals = getIntervals(range);
  const [interval, setIntervalValue] = useState(intervals[0].value);
  const [nodes, setNodes] = useState([]);
  const [node, setNode] = useState(undefined);
  const [loadingNodes, setLoadingNodes] = useState(Boolean(renderNodeSelect && fetchNodes));
  const [refreshKey, setRefreshKey] = useState(0);

  const loadNodes = async () => {
    if (!renderNodeSelect || !fetchNodes) return;
    setLoadingNodes(true);
    const list = await fetchNodes().catch(() => ['']);
    setNodes(list);
    setNode((prev) => (prev !== undefined && list.includes(prev) ? prev : list[0]));
    setLoadingNodes(false);
  };

  useEffect(() => {
    loadNodes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setIntervalValue(getIntervals(range)[0].value);
  }, [range]);

  const refresh = async () => {
    if (groupIndex !== 4) setRange(getRange(groupIndex));
    await loadNodes();
    setRefreshKey((k) => k + 1);
  };

  const ctx = useMemo(
    () => ({ range, interval, node, nodeKey, refreshKey, groupIndex }),
    [range, interval, node, nodeKey, refreshKey, groupIndex]
  );

  return (
    <MonitorContext.Provider value={ctx}>
      <Card
        variant="borderless"
        style={{ borderRadius: 8, marginBottom: 16 }}
        styles={{ body: { padding: '12px 16px' } }}
      >
        <Space wrap size={[12, 8]}>
          <Tooltip title={t('Refresh')}>
            <Button icon={<SyncOutlined />} onClick={refresh} />
          </Tooltip>
          {renderTimeRangeSelect ? (
            <>
              <RangeControls
                groupIndex={groupIndex}
                onGroupChange={setGroupIndex}
                range={range}
                onRangeChange={setRange}
                interval={interval}
                onIntervalChange={setIntervalValue}
              />
            </>
          ) : null}
          {renderNodeSelect && fetchNodes ? (
            loadingNodes ? (
              <Spin size="small" />
            ) : nodes.length && !(nodes.length === 1 && nodes[0] === '') ? (
              <span>
                {t('Node')}:
                <Select
                  value={node}
                  style={{ minWidth: 180, marginLeft: 6 }}
                  onChange={setNode}
                  options={nodes.map((n) => ({ value: n, label: n }))}
                />
              </span>
            ) : null
          ) : null}
        </Space>
      </Card>
      {renderNodeSelect && fetchNodes && loadingNodes ? (
        <div style={{ textAlign: 'center', padding: 40 }}>
          <Spin />
        </div>
      ) : (
        children
      )}
    </MonitorContext.Provider>
  );
}

export function MonitorPage({ title, description, breadcrumb, children, extra }) {
  return (
    <div style={{ maxWidth: 1600, margin: '0 auto' }}>
      <Breadcrumb
        items={(breadcrumb || [title]).map((c) => ({ title: c }))}
        style={{ marginBottom: 16, fontSize: 13 }}
      />
      <div style={{ marginBottom: 20, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 className="page-title" style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>
            {title}
          </h1>
          {description ? (
            <p style={{ color: 'var(--sk-text-tertiary)', fontSize: 13, margin: '4px 0 0' }}>{description}</p>
          ) : null}
        </div>
        {extra}
      </div>
      {children}
    </div>
  );
}

/** Builds the params of a query with the selected node (legacy Charts: hostname / instance) */
const nodeParams = (ctx, params = {}) => {
  const p = { ...params };
  if (ctx.node) p[ctx.nodeKey || 'instance'] = ctx.node;
  return p;
};

/** Generic data hook for a metric card */
export function useMetric({ metricKey, requestType = 'current', params, format, deps = [] }) {
  const ctx = useMonitor();
  const [state, setState] = useState({ loading: true, data: undefined });
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fetchMetric(metricKey, { requestType, params: nodeParams(ctx, params), range: ctx.range, interval: ctx.interval })
      .then((responses) => {
        let data;
        try {
          data = format ? format(responses) : handleResponses(responses);
        } catch {
          data = undefined;
        }
        if (alive) setState({ loading: false, data });
      })
      .catch((err) => {
        reportPrometheusError(err);
        if (alive) setState({ loading: false, data: undefined });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metricKey, requestType, ctx.range, ctx.interval, ctx.node, ctx.refreshKey, ...deps]);
  return state;
}

export const BigNumber = ({ children, color, height = 100 }) => (
  <div
    style={{
      height,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: 24,
      fontWeight: 600,
      color,
    }}
  >
    {children}
  </div>
);

/** Legacy BaseCard ("top card"): current value(s) rendered by `render(data)` */
export function StatCard({ title, metricKey, requestType = 'current', params, format, render, height = 100, extra }) {
  const { data, loading } = useMetric({ metricKey, requestType, params, format });
  const safe = data ?? [];
  return (
    <Card
      title={title}
      size="small"
      variant="borderless"
      style={{ borderRadius: 8, height: '100%' }}
      extra={typeof extra === 'function' ? extra(safe) : extra}
      styles={{ body: { minHeight: height + 24 } }}
      loading={loading}
    >
      {render ? render(safe) : <BigNumber height={height}>{Array.isArray(safe) ? (safe[0]?.y ?? 0) : 0}</BigNumber>}
    </Card>
  );
}

/** Legacy ChartCard: range query rendered as a line chart, with device select and full screen view */
export function ChartCard({
  title,
  metricKey,
  typeKey,
  deviceKey,
  modifyKeys,
  yFormatter,
  height = 260,
  params,
  isModal = false,
}) {
  const { t } = useTranslation();
  const ctx = useMonitor();
  const { data, loading } = useMetric({
    metricKey,
    requestType: 'range',
    params,
    format: (responses) => handleResponses(responses, typeKey, deviceKey, modifyKeys),
  });
  const list = Array.isArray(data) ? data : [];
  const devices = deviceKey ? devicesOf(list) : [];
  const [device, setDevice] = useState(undefined);
  const current = devices.includes(device) ? device : devices[0];
  const shown = devices.length ? list.filter((d) => d.device === current) : list;
  const spanMs = ctx.range[1] - ctx.range[0];

  const openModal = () =>
    Modal.info({
      icon: null,
      width: 1200,
      okText: t('OK'),
      content: (
        <ChartModalContent
          ctx={ctx}
          chartProps={{ title, metricKey, typeKey, deviceKey, modifyKeys, yFormatter, params }}
        />
      ),
    });

  return (
    <Card
      title={title}
      size="small"
      variant="borderless"
      style={{ borderRadius: 8, height: '100%' }}
      loading={loading}
      extra={
        <Space size={4}>
          {devices.length ? (
            <Select
              size="small"
              value={current}
              style={{ width: 150 }}
              onChange={setDevice}
              options={devices.map((d) => ({ value: d, label: d }))}
            />
          ) : null}
          {!isModal ? (
            <Tooltip title={t('Full Screen')}>
              <Button type="text" size="small" icon={<ExpandAltOutlined />} onClick={openModal} />
            </Tooltip>
          ) : null}
        </Space>
      }
    >
      <LineChart data={shown} height={height} yFormatter={yFormatter} spanMs={spanMs} />
    </Card>
  );
}
