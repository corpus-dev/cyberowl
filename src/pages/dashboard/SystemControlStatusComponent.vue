<template>
  <q-card flat bordered class="bg-transparent control-status-card">
    <div class="stat-icon-box">
      <q-icon name="fa-solid fa-sliders"></q-icon>
    </div>
    <div class="control-content q-pa-sm">
      <div class="text-caption text-uppercase text-bold text-grey">
        {{ $t("dashboard.control") }}
      </div>

      <div class="q-mt-xs row items-center no-wrap">
        <div class="text-caption status-label">{{ $t("dashboard.autostart") }}</div>
        <q-chip
          dense
          square
          :color="autoStartEnabled ? 'positive' : 'negative'"
          text-color="white"
          class="q-ml-sm"
        >
          {{ autoStartEnabled ? $t("dashboard.on") : $t("dashboard.off") }}
        </q-chip>
      </div>

      <div class="q-mt-xs row items-center no-wrap">
        <div class="text-caption status-label">{{ $t("dashboard.scheduler") }}</div>
        <q-chip
          dense
          square
          :color="scheduleEnabled ? 'positive' : 'negative'"
          text-color="white"
          class="q-ml-sm"
        >
          {{ scheduleEnabled ? $t("dashboard.on") : $t("dashboard.off") }}
        </q-chip>
      </div>

      <div class="q-mt-xs row items-center no-wrap">
        <div class="text-caption status-label">{{ $t("dashboard.cpuLoad") }}</div>
        <q-chip
          dense
          square
          :color="usageColor(cpuUsagePercent)"
          text-color="white"
          class="q-ml-sm"
        >
          {{ formatPercent(cpuUsagePercent) }}
        </q-chip>
      </div>

      <div class="q-mt-xs row items-center no-wrap">
        <div class="text-caption status-label">{{ $t("dashboard.ramLoad") }}</div>
        <q-chip
          dense
          square
          :color="usageColor(ramUsagePercent)"
          text-color="white"
          class="q-ml-sm"
        >
          {{ formatPercent(ramUsagePercent) }}
        </q-chip>
      </div>

      <div class="text-caption text-grey-7 q-mt-xs">
        {{ $t("dashboard.intervals") }}: {{ intervalsCount }}
      </div>
      <div v-if="intervalLines.length > 0" class="intervals-list text-caption text-grey-7">
        <div v-for="interval in intervalLines" :key="interval">
          {{ interval }}
        </div>
      </div>
    </div>
  </q-card>
</template>

<script lang="ts" setup>
import { onMounted, onUnmounted, ref } from 'vue'

const autoStartEnabled = ref(false)
const scheduleEnabled = ref(false)
const intervalsCount = ref(0)
const intervalLines = ref<string[]>([])
const cpuUsagePercent = ref(0)
const ramUsagePercent = ref(0)

function formatPercent (value: number) {
  return `${value.toFixed(1)}%`
}

function usageColor (value: number) {
  if (value >= 90) {
    return 'negative'
  }
  if (value >= 70) {
    return 'warning'
  }
  return 'positive'
}

async function loadSettingsStatus () {
  const settings = await window.settingsAPI.get()
  autoStartEnabled.value = settings.system.startOnBoot
  scheduleEnabled.value = settings.schedule.enabled
  intervalsCount.value = settings.schedule.intervals.length
  if (settings.schedule.intervals.length > 0) {
    intervalLines.value = settings.schedule.intervals
      .map((interval) => `${interval.startTime}-${interval.endTime}`)
  } else {
    intervalLines.value = []
  }
}

async function loadUsage () {
  const usage = await window.systemAPI.getUsage()
  cpuUsagePercent.value = usage.cpuPercent
  ramUsagePercent.value = usage.ramPercent
}

async function loadStatus () {
  await Promise.all([loadSettingsStatus(), loadUsage()])
}

let usageInterval: ReturnType<typeof setInterval> | undefined
let settingsInterval: ReturnType<typeof setInterval> | undefined

onMounted(async () => {
  await loadStatus()
  usageInterval = setInterval(() => {
    void loadUsage()
  }, 3000)
  settingsInterval = setInterval(() => {
    void loadSettingsStatus()
  }, 15000)
})

onUnmounted(() => {
  if (usageInterval !== undefined) {
    clearInterval(usageInterval)
    usageInterval = undefined
  }
  if (settingsInterval !== undefined) {
    clearInterval(settingsInterval)
    settingsInterval = undefined
  }
})
</script>

<style scoped>
.control-status-card {
  display: flex;
  flex-wrap: nowrap;
  align-items: stretch;
  min-height: 124px;
  overflow: hidden;
  container-type: inline-size;
}

.control-status-card .text-caption {
  font-size: clamp(10px, 4cqi, 12px);
}

.control-status-card .stat-icon-box {
  flex: 0 0 52px;
  min-width: 52px;
  align-self: stretch;
  height: auto;
  border-radius: var(--app-radius) 0 0 var(--app-radius);
}

.control-content {
  flex: 1 1 auto;
  min-width: 0;
}

.status-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.intervals-list {
  margin-top: 2px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.intervals-list > div {
  white-space: nowrap;
}
</style>
