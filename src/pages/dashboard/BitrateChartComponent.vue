<template>
  <div class="chart-wrap" @mouseenter="freezeLiveUpdates" @mouseleave="resumeLiveUpdates">
    <div class="chart-top q-mb-sm">
      <div class="chart-metrics">
        <div class="metric-card">
          <div class="metric-label">{{ $t("dashboard.chart.now") }}</div>
          <div class="metric-value">
            {{ humanBitsString(summary.now * 8, 1, locale) }}
            <q-tooltip v-if="isCompact">
              <div>{{ $t("dashboard.chart.average") }}: {{ humanBitsString(summary.avg * 8, 1, locale) }}</div>
              <div>{{ $t("dashboard.chart.peak") }}: {{ humanBitsString(summary.peak * 8, 1, locale) }}</div>
            </q-tooltip>
          </div>
        </div>
        <div class="metric-card" v-if="!isCompact">
          <div class="metric-label">{{ $t("dashboard.chart.average") }}</div>
          <div class="metric-value">{{ humanBitsString(summary.avg * 8, 1, locale) }}</div>
        </div>
        <div class="metric-card" v-if="!isCompact">
          <div class="metric-label">{{ $t("dashboard.chart.peak") }}</div>
          <div class="metric-value">{{ humanBitsString(summary.peak * 8, 1, locale) }}</div>
        </div>
      </div>

      <div class="chart-controls">
        <button
          type="button"
          class="series-chip peak-marker-chip"
          :class="{ active: showPeakMarker }"
          :aria-pressed="showPeakMarker ? 'true' : 'false'"
          @click="showPeakMarker = !showPeakMarker"
        >
          <span class="dot dot-peak"></span>
          {{ $t("dashboard.chart.peak") }}
        </button>

        <div class="series-chips" v-if="!isCompact">
          <div class="series-chip">
            <span class="dot dot-bitrate"></span>
            {{ $t("dashboard.chart.bitrate") }}
          </div>
          <div class="series-chip">
            <span class="dot dot-trend"></span>
            {{ $t("dashboard.chart.trend") }}
          </div>
        </div>

        <q-btn-toggle
          v-model="selectedRange"
          dense
          unelevated
          no-caps
          class="range-toggle"
          :options="rangeOptions"
        />
      </div>
    </div>

    <div ref="apexHost" class="apex-host">
      <VueApexCharts
        width="100%"
        :height="chartHeight"
        type="area"
        :options="chartOptions"
        :series="seriesData"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { humanBitsString } from 'app/lib/utils/trafficUnits'
import { ModuleExecutionStatisticsEventData } from 'app/lib/module/module'
import { ExecutionLogEntry } from 'app/src-electron/handlers/engine'
import { IpcRendererEvent } from 'electron'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import VueApexCharts from 'vue3-apexcharts'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'

const $q = useQuasar()
const { t, locale } = useI18n()
const MAX_RETENTION_MS = 1000 * 60 * 60 * 12 // 12h local retention
const BITRATE_SMOOTH_ALPHA = 0.55 // higher = closer to raw value

const eventLabelMap: Record<ExecutionLogEntry['type'], string> = {
  STARTED: 'dashboard.chart.events.started',
  STOPPED: 'dashboard.chart.events.stopped',
  ERROR: 'dashboard.chart.events.error'
}

type ChartRangeKey = '5m' | '15m' | '1h' | '6h';
const rangeToMs: Record<ChartRangeKey, number> = {
  '5m': 1000 * 60 * 5,
  '15m': 1000 * 60 * 15,
  '1h': 1000 * 60 * 60,
  '6h': 1000 * 60 * 60 * 6
}
const rangeOptions = computed(() => [
  { label: t('dashboard.chart.ranges.m5'), value: '5m' as ChartRangeKey },
  { label: t('dashboard.chart.ranges.m15'), value: '15m' as ChartRangeKey },
  { label: t('dashboard.chart.ranges.h1'), value: '1h' as ChartRangeKey },
  { label: t('dashboard.chart.ranges.h6'), value: '6h' as ChartRangeKey }
])
const selectedRange = ref<ChartRangeKey>('15m')
const showPeakMarker = ref(true)
const apexHost = ref<HTMLDivElement | null>(null)
const chartHeight = ref(240)
let apexObserver: ResizeObserver | undefined

const selectedRangeMs = computed(() => rangeToMs[selectedRange.value])
const isCompact = computed(() => $q.screen.lt.md)
const nowTs = ref(Date.now())
// Anchor the visible window to the latest data point so the 1s tick does not
// invalidate the EMA/summary computeds when no new statistics arrive.
const effectiveNowTs = computed(() => {
  if (rawPoints.value.length === 0) {
    return nowTs.value
  }
  return rawPoints.value[rawPoints.value.length - 1][0]
})
const rangeStartTs = computed(() => effectiveNowTs.value - selectedRangeMs.value)
let chartTick: number | undefined
const isFrozen = ref(false)
const pendingStatistics = ref<ModuleExecutionStatisticsEventData[]>([])
const pendingExecutionEvents = ref<ExecutionLogEntry[]>([])

const rawPoints = ref<Array<[number, number]>>([])
const executionEvents = ref<ExecutionLogEntry[]>([])

const visiblePoints = computed(() => {
  return rawPoints.value.filter((point) => point[0] >= rangeStartTs.value && point[0] <= effectiveNowTs.value)
})

const smoothedBitratePoints = computed(() => {
  let ema = 0
  return visiblePoints.value.map((point, index) => {
    ema = index === 0 ? point[1] : BITRATE_SMOOTH_ALPHA * point[1] + (1 - BITRATE_SMOOTH_ALPHA) * ema
    return [point[0], Math.round(ema)] as [number, number]
  })
})

const trendPoints = computed(() => {
  const alpha = 0.25
  let ema = 0
  return visiblePoints.value.map((point, index) => {
    ema = index === 0 ? point[1] : alpha * point[1] + (1 - alpha) * ema
    return [point[0], Math.round(ema)] as [number, number]
  })
})

const displayedBitratePoints = computed(() => smoothedBitratePoints.value)

const effectiveRangeStartTs = computed(() => {
  if (displayedBitratePoints.value.length === 0) {
    return rangeStartTs.value
  }
  const firstPointTs = displayedBitratePoints.value[0][0]
  return Math.max(firstPointTs, rangeStartTs.value)
})

const peakPoint = computed(() => {
  if (displayedBitratePoints.value.length === 0) {
    return null
  }
  let peak = displayedBitratePoints.value[0]
  for (const point of displayedBitratePoints.value) {
    if (point[1] > peak[1]) {
      peak = point
    }
  }
  return peak
})

const visibleEvents = computed(() => {
  return executionEvents.value.filter(
    (entry) => entry.timestamp >= rangeStartTs.value && entry.timestamp <= effectiveNowTs.value
  )
})

const summary = computed(() => {
  if (visiblePoints.value.length === 0) {
    return { now: 0, avg: 0, peak: 0 }
  }

  const now = visiblePoints.value[visiblePoints.value.length - 1][1]
  const peak = visiblePoints.value.reduce((max, point) => Math.max(max, point[1]), 0)
  const avg =
    visiblePoints.value.reduce((acc, point) => acc + point[1], 0) / visiblePoints.value.length
  return {
    now: Math.round(now),
    avg: Math.round(avg),
    peak: Math.round(peak)
  }
})

const seriesData = computed(() => [
  {
    name: t('dashboard.chart.bitrate'),
    data: displayedBitratePoints.value
  },
  {
    name: t('dashboard.chart.trend'),
    data: trendPoints.value
  }
])

const chartOptions = computed(() => {
  const textColor = 'var(--app-shell-text)'
  const mutedText = 'var(--app-muted-text)'
  const gridColor = 'var(--app-chart-grid)'
  const tooltipTheme = $q.dark.isActive ? 'dark' : 'light'
  const chartBg = 'transparent'
  const areaOpacity = $q.dark.isActive ? 0.3 : 0.18
  const trendOpacity = $q.dark.isActive ? 0.32 : 0.24

  return {
    chart: {
      id: 'attack-power-datetime',
      type: 'area',
      animations: {
        enabled: true,
        easing: 'easeinout',
        speed: 450,
        dynamicAnimation: {
          enabled: true,
          speed: 450
        }
      },
      zoom: {
        enabled: false
      },
      toolbar: {
        show: false
      },
      foreColor: textColor,
      background: chartBg
    },
    colors: ['var(--app-chart-primary)', 'var(--app-chart-secondary)'],
    stroke: {
      curve: 'smooth',
      width: [2.8, 2],
      dashArray: [0, 6]
    },
    dataLabels: {
      enabled: false
    },
    markers: {
      size: 0,
      hover: {
        size: 4
      }
    },
    fill: {
      type: ['gradient', 'solid'],
      gradient: {
        shade: $q.dark.isActive ? 'dark' : 'light',
        shadeIntensity: 0.45,
        opacityFrom: areaOpacity,
        opacityTo: 0.03,
        stops: [0, 95]
      },
      opacity: [1, trendOpacity]
    },
    grid: {
      borderColor: gridColor,
      strokeDashArray: 4,
      xaxis: {
        lines: {
          show: true
        }
      },
      yaxis: {
        lines: {
          show: true
        }
      }
    },
    annotations: {
      points: showPeakMarker.value && peakPoint.value
        ? [
            {
              x: peakPoint.value[0],
              y: peakPoint.value[1],
              marker: {
                size: 5,
                fillColor: 'var(--app-chart-primary)',
                strokeColor: 'var(--app-chart-tooltip)',
                strokeWidth: 2
              },
              label: {
                borderColor: 'transparent',
                offsetY: -8,
                style: {
                  color: '#fff',
                  background: 'var(--app-chart-primary)',
                  fontSize: '11px'
                },
                text: `${t('dashboard.chart.peak')}: ${humanBitsString(peakPoint.value[1] * 8, 1, locale.value)}`
              }
            }
          ]
        : [],
      xaxis: visibleEvents.value.map((event) => ({
        x: event.timestamp,
        borderColor: event.type === 'ERROR' ? '#ef4444' : 'rgba(100,116,139,0.55)',
        strokeDashArray: 4,
        label: {
          show: event.type === 'ERROR',
          borderColor: 'transparent',
          style: {
            color: '#fff',
            background: event.type === 'ERROR' ? '#ef4444' : '#64748b',
            fontSize: '10px'
          },
          text: t(eventLabelMap[event.type])
        }
      }))
    },
    xaxis: {
      type: 'datetime',
      min: effectiveRangeStartTs.value,
      max: effectiveNowTs.value,
      labels: {
        datetimeUTC: false,
        style: {
          colors: mutedText
        }
      },
      axisBorder: {
        color: gridColor
      },
      axisTicks: {
        color: gridColor
      }
    },
    yaxis: {
      labels: {
        formatter: (val: number) => humanBitsString(Math.max(0, val) * 8, 1, locale.value),
        style: {
          colors: mutedText
        }
      }
    },
    tooltip: {
      theme: tooltipTheme,
      x: {
        formatter: (value: number) =>
          new Date(value).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
          })
      },
      y: {
        formatter: (value: number, ctx: { seriesIndex?: number, dataPointIndex?: number }) => {
          const current = Math.max(0, value)
          if (ctx?.seriesIndex === 0) {
            const i = ctx?.dataPointIndex ?? -1
            const prev = i > 0 ? displayedBitratePoints.value[i - 1]?.[1] ?? current : current
            const delta = current - prev
            const sign = delta > 0 ? '+' : ''
            return `${humanBitsString(current * 8, 1, locale.value)} (${sign}${humanBitsString(delta * 8, 1, locale.value)})`
          }
          return humanBitsString(current * 8, 1, locale.value)
        }
      }
    },
    legend: {
      show: false
    },
    noData: {
      text: t('dashboard.chart.noData'),
      align: 'center',
      verticalAlign: 'middle',
      style: {
        color: mutedText
      }
    },
    theme: {
      mode: $q.dark.isActive ? 'dark' : 'light'
    }
  }
})

// Above the 12h retention window at ~1 point/sec (43 200), so retention —
// not the point cap — bounds how much history survives a long tray hide.
const MAX_RAW_POINTS = 60000

function pruneOldData () {
  const minTs = effectiveNowTs.value - MAX_RETENTION_MS
  if (rawPoints.value.length > 0 && rawPoints.value[0][0] >= minTs && rawPoints.value.length <= MAX_RAW_POINTS) {
    return
  }
  rawPoints.value = rawPoints.value.filter((point) => point[0] >= minTs)
  if (rawPoints.value.length > MAX_RAW_POINTS) {
    rawPoints.value = rawPoints.value.slice(-MAX_RAW_POINTS)
  }
  if (executionEvents.value.length > 0 && executionEvents.value[0].timestamp < minTs) {
    executionEvents.value = executionEvents.value.filter((entry) => entry.timestamp >= minTs)
  }
}

async function loadInitialState () {
  const state = await window.executionEngineAPI.getState()
  rawPoints.value = [...state.statistics]
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((s) => [s.timestamp, Math.round(s.currentSendBitrate)])
  executionEvents.value = [...state.executionLog]
    .filter((entry) => entry.type === 'STARTED' || entry.type === 'STOPPED' || entry.type === 'ERROR')
    .sort((a, b) => a.timestamp - b.timestamp)
  pruneOldData()
}

function onStatisticsUpdate (_e: IpcRendererEvent, data: ModuleExecutionStatisticsEventData) {
  if (isFrozen.value) {
    pendingStatistics.value.push(data)
    // Cap the frozen buffer so a long tray-hidden period cannot grow it
    // without bound; resumeLiveUpdates() prunes by retention anyway.
    if (pendingStatistics.value.length > MAX_RAW_POINTS) {
      pendingStatistics.value.splice(0, pendingStatistics.value.length - MAX_RAW_POINTS)
    }
    return
  }
  nowTs.value = Date.now()
  rawPoints.value.push([data.timestamp || Date.now(), Math.round(data.currentSendBitrate)])
  pruneOldData()
}

function onExecutionLogUpdate (_e: IpcRendererEvent, data: ExecutionLogEntry) {
  if (data.type !== 'STARTED' && data.type !== 'STOPPED' && data.type !== 'ERROR') {
    return
  }
  if (isFrozen.value) {
    pendingExecutionEvents.value.push(data)
    if (pendingExecutionEvents.value.length > 1000) {
      pendingExecutionEvents.value.splice(0, pendingExecutionEvents.value.length - 1000)
    }
    return
  }
  executionEvents.value.push(data)
  pruneOldData()
}

function freezeLiveUpdates () {
  isFrozen.value = true
}

function resumeLiveUpdates () {
  isFrozen.value = false
  if (pendingStatistics.value.length > 0) {
    for (const stat of pendingStatistics.value) {
      rawPoints.value.push([stat.timestamp || Date.now(), Math.round(stat.currentSendBitrate)])
    }
    pendingStatistics.value = []
    rawPoints.value.sort((a, b) => a[0] - b[0])
  }
  if (pendingExecutionEvents.value.length > 0) {
    executionEvents.value.push(...pendingExecutionEvents.value)
    pendingExecutionEvents.value = []
    executionEvents.value.sort((a, b) => a.timestamp - b.timestamp)
  }
  nowTs.value = Date.now()
  pruneOldData()
}

let isMounted = true

onMounted(async () => {
  isMounted = true
  try {
    await loadInitialState()
  } catch (error) {
    console.warn('[BitrateChart] Failed to load initial state', error)
  }
  if (!isMounted) {
    return
  }
  chartTick = window.setInterval(() => {
    if (!isMounted || isFrozen.value || document.hidden) {
      return
    }
    nowTs.value = Date.now()
  }, 1000)
  await Promise.all([
    window.executionEngineAPI.listenForStatistics(onStatisticsUpdate),
    window.executionEngineAPI.listenForExecutionLog(onExecutionLogUpdate)
  ])
  if (isMounted) {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }
  if (isMounted && apexHost.value) {
    apexObserver = new ResizeObserver((entries) => {
      const h = Math.floor(entries[0].contentRect.height)
      // Skip sub-pixel churn so setting the height does not retrigger
      // the observer in an endless loop.
      if (h > 40 && Math.abs(h - chartHeight.value) > 1) {
        chartHeight.value = h
      }
    })
    apexObserver.observe(apexHost.value)
  }
})

onUnmounted(() => {
  isMounted = false
  apexObserver?.disconnect()
  apexObserver = undefined
  if (chartTick !== undefined) {
    clearInterval(chartTick)
    chartTick = undefined
  }
  document.removeEventListener('visibilitychange', onVisibilityChange)
  void window.executionEngineAPI.stopListeningForStatistics(onStatisticsUpdate)
  void window.executionEngineAPI.stopListeningForExecutionLog(onExecutionLogUpdate)
})

function onVisibilityChange () {
  if (document.hidden) {
    freezeLiveUpdates()
  } else {
    resumeLiveUpdates()
  }
}
</script>

<style scoped>
.chart-wrap {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  container-type: inline-size;
}

.apex-host {
  flex: 1 1 auto;
  min-height: 0;
}

.chart-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.chart-metrics {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.metric-card {
  border: 1px solid var(--app-soft-border);
  border-radius: var(--app-radius);
  padding: 5px 9px;
  min-width: 120px;
  min-height: 48px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  background: var(--app-soft-surface);
}

.metric-label {
  font-size: clamp(9px, 1.1cqi, 11px);
  letter-spacing: 0;
  text-transform: uppercase;
  color: var(--app-muted-text);
}

.metric-value {
  font-size: clamp(12px, 1.5cqi, 14px);
  font-weight: 700;
}

.chart-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

.series-chips {
  display: flex;
  align-items: center;
  gap: 8px;
}

.series-chip {
  border: 1px solid var(--app-soft-border);
  border-radius: 999px;
  padding: 2px 8px;
  font-size: clamp(10px, 1.3cqi, 12px);
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  display: inline-block;
}

.dot-bitrate {
  background: var(--app-chart-primary);
}

.dot-trend {
  background: var(--app-chart-secondary);
}

.dot-peak {
  background: var(--app-chart-primary);
}

.peak-marker-chip {
  cursor: pointer;
  background: var(--app-soft-surface);
  color: var(--app-muted-text);
  transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
}

.peak-marker-chip:hover {
  border-color: rgba(194, 143, 44, 0.45);
}

.peak-marker-chip.active {
  color: #1f2418;
  font-weight: 700;
  border-color: rgba(194, 143, 44, 0.58);
  background: rgba(194, 143, 44, 0.2);
}

:global(body.body--dark) .peak-marker-chip.active {
  color: #f8fafc;
}

:deep(.range-toggle) {
  min-width: min(248px, 100%);
}

:deep(.range-toggle .q-btn) {
  border: 1px solid var(--app-soft-border);
  background: transparent;
  color: var(--app-muted-text);
  min-width: 62px;
  flex: 1 1 0;
  padding: 0 8px;
}

:deep(.range-toggle .q-btn.q-btn--active) {
  background: var(--app-nav-active-bg);
  color: #fff;
  border-color: rgba(194, 143, 44, 0.52);
}

@media (max-width: 900px) {
  .chart-top {
    gap: 8px;
  }

  .chart-controls {
    width: 100%;
    justify-content: flex-end;
  }

  :deep(.range-toggle) {
    min-width: 224px;
  }

  .metric-card {
    min-width: 110px;
  }
}
</style>
