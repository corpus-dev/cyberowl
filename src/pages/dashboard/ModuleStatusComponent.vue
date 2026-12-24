<template>
  <q-card flat bordered class="row bg-transparent items-stretch">
    <div class="stat-icon-box">
      <q-icon name="fa-solid fa-layer-group"></q-icon>
    </div>
    <div class="col q-pa-sm" style="min-width: 0;">
      <div class="text-caption text-uppercase text-bold text-grey module-status-caption">
        {{ $t("dashboard.moduleStatus") }}
      </div>
      <div class="text-subtitle2 text-bold module-status-value" :title="displayMessage">{{ displayMessage }}</div>
    </div>
    <div class="col-auto q-pa-sm" style="flex: 0 0 auto; align-self: center;">
      <q-toggle
        size="sm"
        v-model="moduleEnabled"
        @update:model-value="setModuleEnabled"
      />
    </div>
  </q-card>
</template>

<script lang="ts" setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ModuleName } from 'app/lib/module/module'
import { IpcRendererEvent } from 'electron'

interface ExecutionLogEntry {
  type: 'STARTED' | 'STOPPED' | 'ERROR';
  moduleName: ModuleName;
}

const selectedModule = ref('DISTRESS' as ModuleName | null)
const moduleEnabled = ref(false)

const displayMessage = computed(() => {
  if (selectedModule.value == null) {
    return 'NOT CONFIGURED'
  }
  if (moduleEnabled.value) {
    return 'RUNNING | ' + selectedModule.value
  }
  return 'IDLE | ' + selectedModule.value
})

async function loadState () {
  const executionEngineState = await window.executionEngineAPI.getState()
  moduleEnabled.value = executionEngineState.run
  selectedModule.value = executionEngineState.moduleToRun || null
}

async function setModuleEnabled (newValue: boolean) {
  moduleEnabled.value = newValue
  if (newValue) {
    await window.executionEngineAPI.startModule()
  } else {
    await window.executionEngineAPI.stopModule()
  }

  await loadState()
}

function onExecutionLog (_e: IpcRendererEvent, data: ExecutionLogEntry) {
  if (data.type === 'STARTED') {
    moduleEnabled.value = true
    selectedModule.value = data.moduleName
    return
  }

  if (data.type === 'STOPPED' || data.type === 'ERROR') {
    moduleEnabled.value = false
  }
}

onMounted(async () => {
  await window.executionEngineAPI.listenForExecutionLog(onExecutionLog)
  await loadState()
})

onUnmounted(() => {
  void window.executionEngineAPI.stopListeningForExecutionLog(onExecutionLog)
})
</script>

<style scoped>
/* Text scales with the card width (cqi), not the window: the same card
   shows the full "RUNNING | MHDDOS_PROXY" when wide and wraps to two
   lines instead of cutting the name off when narrow. */
.module-status-caption.text-caption {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: clamp(8px, 3.2cqi, 11px);
}

.module-status-value.text-subtitle2 {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: clamp(12px, 4.4cqi, 15px);
  line-height: 1.3;
}

@container stat-card (max-width: 320px) {
  .module-status-value.text-subtitle2 {
    overflow: visible;
    text-overflow: clip;
    white-space: normal;
    overflow-wrap: break-word;
    font-size: clamp(10px, 4cqi, 12px);
    line-height: 1.25;
  }
}
</style>
