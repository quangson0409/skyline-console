import React, { useLayoutEffect, useMemo, useState } from 'react';
import { Empty, theme } from 'antd';
import { useThemeStore, THEMES } from '@/store/themeStore';
import { formatFullTime, formatTick } from './format';

/** Lightweight SVG line chart shared by Monitor Center and the instance Monitor tab. */

/* Validated categorical palette (dataviz reference instance), fixed order - never cycled by rank */
const SERIES_LIGHT = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];
const SERIES_DARK = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'];

export const useSeriesColors = () => {
  const { currentTheme } = useThemeStore();
  return currentTheme === THEMES.DARK ? SERIES_DARK : SERIES_LIGHT;
};

// Callback ref: a chart first renders its empty state without the measured element, so the element can appear
// later; measuring only on mount left width 0 and drew a 120px chart with overlapping ticks.
export const useWidth = () => {
  const [el, setEl] = useState(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return undefined;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
};

export const niceMax = (v) => {
  if (!v || v <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return n * exp;
};

export const defaultFormat = (v) => {
  const n = Number(v);
  if (Math.abs(n) >= 1e6) return `${Number((n / 1e6).toFixed(2))}M`;
  if (Math.abs(n) >= 1e3) return `${Number((n / 1e3).toFixed(2))}K`;
  return `${Number(n.toFixed(2))}`;
};

const Legend = ({ items }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 12, marginTop: 6 }}>
    {items.map((it) => (
      <span key={it.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <span style={{ width: 10, height: 10, borderRadius: 3, background: it.color }} />
        <span style={{ opacity: 0.85 }}>{it.name}</span>
      </span>
    ))}
  </div>
);

/** Multi-series time line chart. data = [{ x: unixSeconds, y, type }] */
export function LineChart({
  data = [],
  height = 260,
  yFormatter = defaultFormat,
  spanMs = 3600000,
  xFormatter,
  tooltipXFormatter,
}) {
  const { token } = theme.useToken();
  const colors = useSeriesColors();
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);

  const { series, xs, maxY } = useMemo(() => {
    const groups = new Map();
    data.forEach((d) => {
      const key = d.type ?? '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(d);
    });
    const list = [...groups.entries()].map(([name, points]) => ({ name, points: points.sort((a, b) => a.x - b.x) }));
    const allX = [...new Set(data.map((d) => d.x))].sort((a, b) => a - b);
    return { series: list, xs: allX, maxY: niceMax(Math.max(0, ...data.map((d) => d.y || 0))) };
  }, [data]);

  if (!data.length) {
    return (
      <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
      </div>
    );
  }

  const pad = { l: 56, r: 12, t: 10, b: 26 };
  const w = Math.max(width, 120);
  const innerW = w - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const minX = xs[0];
  const maxX = xs[xs.length - 1] === minX ? minX + 1 : xs[xs.length - 1];
  const sx = (x) => pad.l + ((x - minX) / (maxX - minX)) * innerW;
  const sy = (y) => pad.t + innerH - (y / maxY) * innerH;
  const ticksY = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxY);
  const tickCount = Math.max(2, Math.min(6, Math.floor(innerW / 110)));
  const ticksX =
    xFormatter && xs.length <= 10
      ? xs
      : Array.from({ length: tickCount }, (_, i) => minX + ((maxX - minX) * i) / (tickCount - 1));
  const colorOf = (i) => colors[i % colors.length];

  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const x = minX + ((px - pad.l) / innerW) * (maxX - minX);
    let nearest = xs[0];
    xs.forEach((v) => {
      if (Math.abs(v - x) < Math.abs(nearest - x)) nearest = v;
    });
    setHover(nearest);
  };

  const hoverRows =
    hover !== null
      ? series
          .map((s, i) => ({ name: s.name, color: colorOf(i), point: s.points.find((p) => p.x === hover) }))
          .filter((r) => r.point)
      : [];

  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      <svg width={w} height={height} role="img" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {ticksY.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={w - pad.r} y1={sy(v)} y2={sy(v)} stroke={token.colorBorderSecondary} strokeWidth={1} />
            <text x={pad.l - 6} y={sy(v) + 4} fontSize={10} textAnchor="end" fill={token.colorTextTertiary}>
              {yFormatter(v)}
            </text>
          </g>
        ))}
        {ticksX.map((v, i) => (
          <text
            key={v}
            x={sx(v)}
            y={height - 8}
            fontSize={10}
            textAnchor={i === ticksX.length - 1 && ticksX.length > 1 ? 'end' : i === 0 ? 'start' : 'middle'}
            fill={token.colorTextTertiary}
          >
            {xFormatter ? xFormatter(v) : formatTick(v, spanMs)}
          </text>
        ))}
        {series.map((s, i) => (
          <path
            key={s.name}
            d={s.points.map((p, j) => `${j ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')}
            fill="none"
            stroke={colorOf(i)}
            strokeWidth={2}
            strokeLinejoin="round"
          />
        ))}
        {hover !== null ? (
          <g>
            <line
              x1={sx(hover)}
              x2={sx(hover)}
              y1={pad.t}
              y2={pad.t + innerH}
              stroke={token.colorTextQuaternary}
              strokeDasharray="3 3"
            />
            {hoverRows.map((r) => (
              <circle
                key={r.name}
                cx={sx(hover)}
                cy={sy(r.point.y)}
                r={4}
                fill={r.color}
                stroke={token.colorBgContainer}
                strokeWidth={2}
              />
            ))}
          </g>
        ) : null}
      </svg>
      {hover !== null && hoverRows.length ? (
        <div
          style={{
            position: 'absolute',
            top: 8,
            left: sx(hover) > w / 2 ? Math.max(0, sx(hover) - 200) : sx(hover) + 12,
            minWidth: 160,
            padding: '6px 10px',
            borderRadius: 6,
            background: token.colorBgElevated,
            boxShadow: token.boxShadowSecondary,
            fontSize: 12,
            pointerEvents: 'none',
            zIndex: 2,
          }}
        >
          <div style={{ color: token.colorTextSecondary, marginBottom: 4 }}>
            {tooltipXFormatter ? tooltipXFormatter(hover) : formatFullTime(hover)}
          </div>
          {hoverRows.map((r) => (
            <div key={r.name} style={{ display: 'flex', alignItems: 'center', gap: 6, color: token.colorText }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: r.color }} />
              <span style={{ flex: 1 }}>{r.name || '-'}</span>
              <b>{yFormatter(r.point.y)}</b>
            </div>
          ))}
        </div>
      ) : null}
      {series.length > 1 ? <Legend items={series.map((s, i) => ({ name: s.name || '-', color: colorOf(i) }))} /> : null}
    </div>
  );
}
