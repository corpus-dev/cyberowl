<template>
  <q-card flat bordered class="row bg-transparent items-stretch">
    <div class="stat-icon-box">
      <q-icon name="fa-solid fa-user"></q-icon>
    </div>
    <div class="col q-pa-sm">
      <div class="text-caption text-uppercase text-bold text-grey text-no-wrap" :title="`${$t('dashboard.corpusTitle')} (${configDetails})`">
        {{ $t('dashboard.corpusTitle') }}

        <q-icon
          name="info"
          size="20px"
          style="margin-bottom: 2px"
          color="negative"
          v-if="corpusNameLoadError != ''"
          ><q-tooltip> {{ corpusNameLoadError }} </q-tooltip></q-icon
        >

        <q-icon
          name="info"
          size="20px"
          style="margin-bottom: 2px"
          color="info"
          v-if="corpusAPIKeyEmpty"
          ><q-tooltip>
            {{ $t("dashboard.corpusAPIKeyEmpty") }}
          </q-tooltip></q-icon
        >
      </div>
      <div class="text-subtitle1 text-bold text-ellipsis" style="min-width: 0;">{{ name }} {{ uuid }}</div>
    </div>
  </q-card>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCorpusStats } from 'src/composables/useCorpusStats'

const { t } = useI18n()
const configDetails = ref(t('dashboard.corpusDetails'))
const name = ref('')
const uuid = ref(t('dashboard.notConfigured'))

const corpusNameLoadError = ref('')
const corpusAPIKeyEmpty = ref(false)
const { login, error, apiKeyEmpty, hasData } = useCorpusStats()

async function loadId () {
  const settings = await window.settingsAPI.get()
  if (settings.corpus.uuid !== '') {
    const rawUuid = settings.corpus.uuid
    uuid.value = rawUuid.length > 4 ? rawUuid.slice(0, 1) + '...' + rawUuid.slice(-3) : rawUuid
  } else {
    uuid.value = t('dashboard.notConfigured')
  }

  if (settings.corpus.uuid !== '' && settings.corpus.apiKey !== '') {
    configDetails.value = t('dashboard.corpusDetails')
  } else if (settings.corpus.uuid !== '') {
    configDetails.value = t('dashboard.corpusIdOnly')
  } else if (settings.corpus.apiKey !== '') {
    configDetails.value = t('dashboard.corpusApiKeyOnly')
  } else {
    configDetails.value = t('dashboard.notConfigured')
  }
}

onMounted(async () => {
  await loadId()
})

watch([login, error, apiKeyEmpty, hasData], () => {
  if (hasData.value) {
    name.value = login.value
    corpusAPIKeyEmpty.value = false
    corpusNameLoadError.value = ''
    return
  }

  if (apiKeyEmpty.value) {
    name.value = ''
    corpusAPIKeyEmpty.value = true
    corpusNameLoadError.value = ''
    return
  }

  if (error.value !== '') {
    name.value = ''
    corpusAPIKeyEmpty.value = false
    corpusNameLoadError.value = error.value
  }
}, { immediate: true })
</script>
