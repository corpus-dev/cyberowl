<template>
    <q-scroll-area
        ref="scroll"
        outlined
        style="height: 260px; max-height: 360px;"
        class="execution-log-scroll q-mt-sm"
    >
        <pre class="execution-log-pre">{{ log }}</pre>
    </q-scroll-area>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { IpcRendererEvent } from 'electron'
import { QScrollArea } from 'quasar'

const log = ref('')
const scroll = ref<QScrollArea>()
let scrollFrame: number | undefined

function scrollToBottomSoon () {
  if (scrollFrame !== undefined) {
    return
  }

  scrollFrame = window.requestAnimationFrame(() => {
    scrollFrame = undefined
    scroll.value?.setScrollPercentage('vertical', 1, 0)
  })
}

function appendLog (data: string) {
  log.value += data
  if (log.value.length > 10000) {
    log.value = log.value.slice(-9000)
  }
  scrollToBottomSoon()
}

async function loadState () {
  const executionEngineState = await window.executionEngineAPI.getState()
  log.value = executionEngineState.executionLog.map((e) => JSON.stringify(e) + '\n').join('')
  log.value += executionEngineState.stdOut.join('')
  log.value += executionEngineState.stdErr.join('')

  // Has to be executed after first draw of the component to be able to adjust size
  setTimeout(() => {
    scrollToBottomSoon()
  }, 500)
}

function onExecutionLog (_e: IpcRendererEvent, data: unknown) {
  appendLog(JSON.stringify(data) + '\n')
}

function onStdOut (_e: IpcRendererEvent, data: string) {
  appendLog(data)
}

function onStdErr (_e: IpcRendererEvent, data: string) {
  appendLog(data)
}

onMounted(async () => {
  window.executionEngineAPI.listenForExecutionLog(onExecutionLog)
  window.executionEngineAPI.listenForStdOut(onStdOut)
  window.executionEngineAPI.listenForStdErr(onStdErr)
  await loadState()
})

onUnmounted(() => {
  window.executionEngineAPI.stopListeningForExecutionLog(onExecutionLog)
  window.executionEngineAPI.stopListeningForStdOut(onStdOut)
  window.executionEngineAPI.stopListeningForStdErr(onStdErr)
  if (scrollFrame !== undefined) {
    window.cancelAnimationFrame(scrollFrame)
    scrollFrame = undefined
  }
})

</script>

<style scoped>
.execution-log-scroll {
    border: 1px solid rgba(112, 130, 72, 0.32);
    border-radius: var(--app-radius);
    border-color: var(--app-panel-border);
    background:
        linear-gradient(180deg, rgba(255, 255, 255, 0.04), transparent 18px),
        var(--app-log-bg);
}

.execution-log-pre {
    margin: 0;
    padding: 12px 14px;
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 13px;
    line-height: 1.45;
    font-family: "JetBrains Mono", "Fira Code", "Consolas", monospace;
    color: var(--app-log-text);
    text-shadow: 0 0 10px rgba(194, 143, 44, 0.08);
}
</style>
