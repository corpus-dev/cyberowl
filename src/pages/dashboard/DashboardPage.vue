<template>
  <q-page padding class="dashboard-page">
    <div class="stat-row">
      <div class="stat-col">
        <ModuleStatusComponent />
      </div>
      <div class="stat-col">
        <BytesSendComponent />
      </div>
      <div class="stat-col">
        <CorpusIDComponent />
      </div>
      <div class="stat-col">
        <ActiveConnectionsComponent />
      </div>
    </div>
    <q-card class="dashboard-panel q-mt-sm q-pa-md" flat bordered>
      <q-card-section class="text-bold text-h5 q-pa-none q-pl-md">{{
        $t('dashboard.statistics')
      }}</q-card-section>
      <BitrateChartComponent class="fit" />
    </q-card>
    <q-card
      class="execution-log-card q-mt-md"
      flat
      bordered
    >
      <q-card-section class="execution-log-header text-bold text-h5 q-pb-sm">
        {{ $t('modules.active.executionLog') }}:
      </q-card-section>
      <q-card-section class="q-pt-none">
        <CombinedLogOutputComponent />
      </q-card-section>
    </q-card>
  </q-page>
</template>

<script lang="ts" setup>
import ModuleStatusComponent from './ModuleStatusComponent.vue'
import BytesSendComponent from './BytesSendComponent.vue'
import CorpusIDComponent from './CorpusIDComponent.vue'
import ActiveConnectionsComponent from './ActiveConnectionsComponent.vue'
import { defineAsyncComponent } from 'vue'

const BitrateChartComponent = defineAsyncComponent(() => import('./BitrateChartComponent.vue'))
import CombinedLogOutputComponent from '../modules/CombinedLogOutputComponent.vue'
</script>

<style scoped>
/* Fit the whole page in the viewport (minus the 57px header): the chart
   card absorbs free height, the stat row and log card keep their size,
   so no page scroll is needed at any window height. */
.dashboard-page {
  height: calc(100dvh - 57px);
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: hidden;
  box-sizing: border-box;
}

.stat-row {
  flex: 0 0 auto;
}

.dashboard-panel {
  flex: 1 1 auto;
  min-height: 240px;
  display: flex;
  flex-direction: column;
}

@media (max-height: 720px) {
  .dashboard-page {
    height: auto;
    min-height: calc(100dvh - 57px);
    overflow: visible;
  }

  /* Definite height breaks the ResizeObserver feedback loop that
     otherwise grows the chart until the page scrolls. */
  .dashboard-panel {
    flex: 0 0 320px;
    height: 320px;
  }
}

.dashboard-panel > .fit {
  flex: 1 1 auto;
  min-height: 0;
}

.execution-log-card {
  flex: 0 0 auto;
}

/* All four stat cards share one adaptive width. Breaks to 2 per row on
   narrower windows, 1 per row on phones. */
.stat-row {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 8px;
}

.stat-col {
  flex: 1 1 0;
  min-width: 0;
  /* Lets stat cards scale their text with the card width (cqi units). */
  container-type: inline-size;
  container-name: stat-card;
}

.stat-col > .q-card {
  height: 100%;
}

@media (max-width: 1399px) {
  .stat-col {
    flex: 1 1 calc(50% - 4px);
  }
}

@media (max-width: 599px) {
  .stat-col {
    flex: 1 1 100%;
  }
}

.execution-log-card {
  border-radius: var(--app-radius);
  background: var(--app-panel-bg);
  border-color: var(--app-panel-border);
}

.dashboard-panel {
  border-radius: var(--app-radius);
  background: var(--app-panel-bg);
  border-color: var(--app-panel-border);
}

.execution-log-header {
  border-bottom-width: 1px;
  border-bottom-style: solid;
  border-bottom-color: var(--app-panel-header-border);
}
</style>
