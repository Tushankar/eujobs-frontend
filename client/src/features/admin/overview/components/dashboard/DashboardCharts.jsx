import { useEffect, useRef, useState } from 'react'
import { countScale } from '@/features/admin/overview/chartScale.js'
import { cx } from '@/utils/cx.js'
import styles from './DashboardCharts.module.css'

/*
 * Admin › Dashboard charts (2026-11-30): drawn in real pixels at the box's size like the Analytics chart, so the axis
 * text stays 11px on a phone. Each chart is one `role="img"` with every value in its label; hover or tap shows a tooltip.
 * Series colours: c1 / c2 / c3 = --chart-1 / --chart-2 / --chart-3; the previous period is a dashed --chart-previous line.
 */

const TOP = 12
const BOTTOM = 28
const RIGHT = 4
const LABEL_SPACE = 56

function useSize() {
  const ref = useRef(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) }))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, size]
}

function barPath(x, width, top, baseline) {
  const radius = Math.min(4, (baseline - top) / 2, width / 2)
  return `M${x} ${baseline}V${top + radius}a${radius} ${radius} 0 0 1 ${radius} ${-radius}h${width - 2 * radius}a${radius} ${radius} 0 0 1 ${radius} ${radius}V${baseline}Z`
}

/** The axis, the x labels (thinned to fit) and the pointer: what both charts share. */
function useFrame({ labels, max, width, height, formatTick }) {
  const { ceiling, ticks } = countScale(max)
  const tickText = ticks.map((tick) => formatTick(tick))
  const left = Math.max(...tickText.map((text) => text.length)) * 7 + 12
  const baseline = height - BOTTOM
  const band = Math.max(width - left - RIGHT, 0) / Math.max(labels.length, 1)
  const every = Math.max(1, Math.ceil(labels.length / Math.max(1, Math.floor((width - left) / LABEL_SPACE))))
  return {
    ticks,
    tickText,
    left,
    baseline,
    band,
    every,
    xAt: (index) => left + band * (index + 0.5),
    yAt: (value) => baseline - (value / ceiling) * (baseline - TOP),
  }
}

function Axis({ frame, width, labels, active }) {
  return (
    <>
      {frame.ticks.map((tick, index) => (
        <g key={tick}>
          <line x1={frame.left} x2={width - RIGHT} y1={frame.yAt(tick)} y2={frame.yAt(tick)} className={tick === 0 ? styles.axis : styles.grid} />
          <text x={frame.left - 8} y={frame.yAt(tick)} dy="0.32em" textAnchor="end" className={styles.tick}>
            {frame.tickText[index]}
          </text>
        </g>
      ))}
      {labels.map((label, index) =>
        index % frame.every === 0 || index === active ? (
          <text key={index} x={frame.xAt(index)} y={frame.baseline + 18} textAnchor="middle" className={cx(styles.tick, index === active && styles.tickActive)}>
            {label}
          </text>
        ) : null,
      )}
    </>
  )
}

function Tooltip({ frame, width, title, rows }) {
  return (
    <div className={styles.tooltip} style={{ left: Math.min(Math.max(frame.x, 84), width - 84) }} aria-hidden="true">
      <p className={styles.tooltipLabel}>{title}</p>
      {rows.map((row) => (
        <p key={row.key} className={cx(styles.tooltipRow, styles[row.tone])}>
          <span className={cx(styles.key, row.dashed && styles.keyDashed)} />
          <strong>{row.value}</strong>
          {row.label}
        </p>
      ))}
    </div>
  )
}

function usePointer(frame, count) {
  const [active, setActive] = useState(null)
  const pick = (event) => {
    const index = Math.floor((event.clientX - event.currentTarget.getBoundingClientRect().left - frame.left) / frame.band)
    setActive(index >= 0 && index < count ? index : null)
  }
  return [active, { onPointerMove: pick, onPointerDown: pick, onPointerLeave: () => setActive(null) }]
}

/**
 * This period as a line with its area, the previous period as a dashed line (index by index: day 1 against day 1).
 * `formatValue` reads a value, `formatTick` an axis step.
 */
export function TrendChart({ labels, values, previous, label, previousLabel, previousLabels, formatValue, formatTick = formatValue, summary, empty, height = 240, tone = 'c1' }) {
  const [ref, { width }] = useSize()
  const all = [...values, ...(previous ?? [])]
  const nothing = all.every((value) => !value)
  const frame = useFrame({ labels, max: Math.max(...all, 0), width, height, formatTick })
  const [active, pointer] = usePointer(frame, labels.length)
  const points = (series) => series.map((value, index) => `${frame.xAt(index)},${frame.yAt(value)}`)
  const now = points(values)
  return (
    <div ref={ref} className={styles.root} style={{ height }} role="img" aria-label={summary}>
      {width > 0 && (
        <svg width={width} height={height} className={styles.svg} aria-hidden="true" {...pointer}>
          {active !== null && <line x1={frame.xAt(active)} x2={frame.xAt(active)} y1={TOP} y2={frame.baseline} className={styles.crosshair} />}
          <Axis frame={frame} width={width} labels={labels} active={active} />
          {!nothing && (
            <>
              {previous && <polyline points={points(previous).join(' ')} className={styles.previous} />}
              <g className={styles[tone]}>
                <path d={`M${frame.xAt(0)},${frame.baseline}L${now.join('L')}L${frame.xAt(values.length - 1)},${frame.baseline}Z`} className={styles.area} />
                <polyline points={now.join(' ')} className={styles.line} />
                {active !== null && <circle cx={frame.xAt(active)} cy={frame.yAt(values[active])} r={5} className={styles.dot} />}
              </g>
            </>
          )}
        </svg>
      )}
      {nothing && width > 0 && (
        <p className={styles.empty} style={{ left: frame.left, bottom: BOTTOM }}>
          {empty}
        </p>
      )}
      {active !== null && width > 0 && (
        <Tooltip
          frame={{ x: frame.xAt(active) }}
          width={width}
          title={labels[active]}
          rows={[
            { key: 'now', tone, value: formatValue(values[active]), label },
            ...(previous ? [{ key: 'previous', tone: 'previousTone', dashed: true, value: formatValue(previous[active] ?? 0), label: previousLabels ? `${previousLabel} (${previousLabels[active]})` : previousLabel }] : []),
          ]}
        />
      )}
    </div>
  )
}

/** One or more series side by side per label (`series`: [{ key, label, values, tone }]). */
export function BarChart({ labels, series, formatValue, formatTick = formatValue, summary, empty, height = 200 }) {
  const [ref, { width }] = useSize()
  const all = series.flatMap((item) => item.values)
  const nothing = all.every((value) => !value)
  const frame = useFrame({ labels, max: Math.max(...all, 0), width, height, formatTick })
  const [active, pointer] = usePointer(frame, labels.length)
  const gap = 2
  const barWidth = Math.min(22, Math.max(3, (frame.band * 0.64 - gap * (series.length - 1)) / series.length))
  const groupWidth = barWidth * series.length + gap * (series.length - 1)
  return (
    <div ref={ref} className={styles.root} style={{ height }} role="img" aria-label={summary}>
      {width > 0 && (
        <svg width={width} height={height} className={styles.svg} aria-hidden="true" {...pointer}>
          {active !== null && <rect x={frame.left + frame.band * active + 2} y={TOP} width={Math.max(frame.band - 4, 0)} height={frame.baseline - TOP} rx="6" className={styles.hoverBand} />}
          <Axis frame={frame} width={width} labels={labels} active={active} />
          {labels.map((label, index) =>
            series.map((item, order) =>
              item.values[index] > 0 ? (
                <path
                  key={`${index}-${item.key}`}
                  d={barPath(frame.xAt(index) - groupWidth / 2 + order * (barWidth + gap), barWidth, frame.yAt(item.values[index]), frame.baseline)}
                  className={cx(styles.bar, styles[item.tone])}
                />
              ) : null,
            ),
          )}
        </svg>
      )}
      {nothing && width > 0 && (
        <p className={styles.empty} style={{ left: frame.left, bottom: BOTTOM }}>
          {empty}
        </p>
      )}
      {active !== null && width > 0 && (
        <Tooltip
          frame={{ x: frame.xAt(active) }}
          width={width}
          title={labels[active]}
          rows={series.map((item) => ({ key: item.key, tone: item.tone, value: formatValue(item.values[active]), label: item.label }))}
        />
      )}
    </div>
  )
}

/** A small bar sparkline without axes (each series on its own scale). */
export function MiniBars({ values, tone = 'c1', summary }) {
  const top = Math.max(...values, 0)
  return (
    <div className={styles.mini} role="img" aria-label={summary}>
      {values.map((value, index) => (
        <span key={index} className={cx(styles.miniBar, styles[tone], !value && styles.miniZero)} style={{ height: top ? `${Math.max(6, (value / top) * 100)}%` : '6%' }} />
      ))}
    </div>
  )
}

/** A labelled share bar: `value` of `max` (0 … 1 fill). */
export function Meter({ label, value, fraction, tone = 'c1' }) {
  return (
    <div className={styles.meter}>
      <p className={styles.meterHead}>
        <span>{label}</span>
        <strong>{value}</strong>
      </p>
      <span className={styles.meterTrack}>
        <span className={cx(styles.meterFill, styles[tone])} style={{ width: `${Math.min(1, Math.max(0, fraction || 0)) * 100}%` }} />
      </span>
    </div>
  )
}

/** Proportions of a whole in one rounded bar (`parts`: [{ key, value, tone }]). */
export function SplitBar({ parts, summary }) {
  const sum = parts.reduce((total, part) => total + part.value, 0)
  return (
    <div className={styles.split} role="img" aria-label={summary}>
      {parts.map((part) =>
        part.value > 0 ? <span key={part.key} className={cx(styles.splitPart, styles[part.tone])} style={{ flexGrow: part.value, flexBasis: 0, minWidth: 4 }} /> : null,
      )}
      {sum === 0 && <span className={styles.splitEmpty} />}
    </div>
  )
}

export function Swatch({ tone }) {
  return <span className={cx(styles.swatch, styles[tone])} aria-hidden="true" />
}
