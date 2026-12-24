<template>
  <q-layout view="lHh Lpr lFf" class="app-shell-layout">
    <q-header bordered class="app-shell-header">
      <q-toolbar>
        <q-btn
          flat
          dense
          round
          color="primary"
          icon="menu"
          :aria-label="$t('layout.menuAria')"
          @click="toggleLeftDrawer"
        />

        <q-toolbar-title
          class="text-right q-pr-md text-subtitle2 ellipsis"
          style="min-width: 0"
        >
          <ShortStatisticsComponent />
        </q-toolbar-title>

        <q-btn
          flat
          dense
          round
          color="primary"
          :icon="appearanceStore.isDarkTheme ? 'light_mode' : 'dark_mode'"
          :aria-label="$t('settings.theme')"
          @click="toggleTheme"
        />

        <q-btn
          flat
          dense
          round
          color="primary"
          icon="ac_unit"
          class="easter-artifact"
          :class="{ 'easter-artifact--unlocked': appearanceStore.newYearUnlocked }"
          :aria-label="$t('game.title')"
          @click="gameOpen = true"
        >
          <q-tooltip>{{ $t('game.title') }}</q-tooltip>
        </q-btn>

        <div class="app-version">
          v{{ version }}
        </div>
      </q-toolbar>
    </q-header>

    <q-drawer v-model="leftDrawerOpen" :width="260" show-if-above bordered class="app-shell-drawer">
      <q-list>
        <q-item-label header class="text-center text-bold text-uppercase app-nav-title">
          {{ $t("layout.appName") }}
        </q-item-label>
        <div class="row justify-center app-logo-wrap">
          <img src="~assets/icon.png" class="app-logo" alt="Cyber Owl" />
        </div>

        <q-list class="app-nav-list">
          <q-item
            v-for="page of pages"
            :key="page.name"
            clickable
            v-ripple
            :aria-current="($route.name as string).startsWith(page.name) ? 'page' : undefined"
            :class="[
              'app-nav-item',
              ($route.name as string).startsWith(page.name) ? 'app-nav-item--active' : ''
            ]"
            @click="goToPage(page.page)"
          >
            <q-item-section avatar>
              <q-icon size="xs" :name="page.icon"></q-icon>
            </q-item-section>
            <q-item-section>
              <q-item-label class="text-subtitle1 text-bold">{{ $t(page.title) }}</q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
        <div class="app-control-wrap">
          <SystemControlStatusComponent />
        </div>
      </q-list>
    </q-drawer>

    <q-page-container>
      <router-view />
    </q-page-container>

    <NewYearGameDialog v-model="gameOpen" />
  </q-layout>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import { version } from '../../package.json'
import { useAppearanceStore } from 'src/appearance/store'

const router = useRouter()
const $q = useQuasar()
const appearanceStore = useAppearanceStore()

async function toggleTheme () {
  await appearanceStore.setTheme(appearanceStore.isDarkTheme ? 'light' : 'dark')
  appearanceStore.applyRuntimeAppearance($q.dark)
}

import ShortStatisticsComponent from './ShortStatisticsComponent.vue'
import SystemControlStatusComponent from 'src/pages/dashboard/SystemControlStatusComponent.vue'
import NewYearGameDialog from 'src/pages/game/NewYearGameDialog.vue'

const pages = [
  {
    name: 'dashboard',
    title: 'layout.dashboard',
    page: 'dashboard',
    icon: 'dashboard'
  },
  {
    name: 'modules',
    title: 'layout.modules',
    page: 'modules_active',
    icon: 'apps'
  },
  {
    name: 'settings',
    title: 'layout.settings',
    page: 'settings',
    icon: 'settings'
  },
  {
    name: 'schedule',
    title: 'layout.schedule',
    page: 'schedule',
    icon: 'schedule'
  },
  { name: 'personal_stats', title: 'layout.personal_stats', page: 'personal_stats', icon: 'person' },
  { name: 'top', title: 'layout.top', page: 'top', icon: 'leaderboard' },
  {
    name: 'developers',
    title: 'layout.developers',
    page: 'developers',
    icon: 'person'
  }
] as Array<{
  name: string;
  title: string;
  page: string;
  icon: string;
}>

const leftDrawerOpen = ref(false)
const gameOpen = ref(false)

function toggleLeftDrawer () {
  leftDrawerOpen.value = !leftDrawerOpen.value
}

async function goToPage (page: string) {
  await router.push({ name: page })
}
</script>

<style lang="scss" scoped>
.app-shell-header {
  background: color-mix(in srgb, var(--app-shell-surface-strong) 82%, transparent);
  backdrop-filter: blur(12px) saturate(1.4);
  -webkit-backdrop-filter: blur(12px) saturate(1.4);
  color: var(--app-shell-text);
  border-bottom: 1px solid var(--app-nav-border);
  box-shadow: var(--app-shadow-sm), inset 0 -2px 0 var(--app-accent-warm);
}

.app-shell-drawer {
  background: color-mix(in srgb, var(--app-shell-surface) 88%, transparent);
  backdrop-filter: blur(12px) saturate(1.3);
  -webkit-backdrop-filter: blur(12px) saturate(1.3);
  color: var(--app-shell-text);
  border-right: 1px solid var(--app-nav-border);
}

.app-shell-drawer :deep(.q-drawer__content) {
  background: var(--app-shell-surface);
  color: var(--app-shell-text);
  overflow-y: auto;
}

.app-nav-title {
  color: var(--app-shell-text-muted);
  font-size: clamp(18px, 10.5cqi, 28px);
  letter-spacing: 0.04em;
  line-height: 1.18;
  padding: 18px 12px 10px;
}

.app-version {
  font-size: clamp(11px, 1.2cqi, 13px);
  white-space: nowrap;
}

.app-nav-item {
  color: var(--app-shell-text);
  min-height: 36px;
  border-bottom: 1px solid var(--app-nav-border);
  transition: background-color 0.18s ease, color 0.18s ease;
}

:global(body.app-theme--dark) .app-nav-title,
:global(body.app-theme--dark) .app-nav-item {
  text-shadow: 0 1px 0 rgba(0, 0, 0, 0.38);
}

.app-nav-item--active {
  background: var(--app-nav-hover-bg);
  color: var(--app-shell-text);
  box-shadow: inset 3px 0 0 var(--app-accent-warm);
}

.app-nav-list {
  border-top: 1px solid var(--app-nav-border);
}

.app-logo {
  width: clamp(96px, 50cqi, 132px);
  height: auto;
  aspect-ratio: 1;
  object-fit: contain;
  filter: drop-shadow(0 10px 18px rgba(0, 0, 0, 0.34));
}

.app-logo-wrap {
  margin-top: 2px;
  margin-bottom: 12px;
  position: relative;
  width: 180px;
  height: 138px;
  margin-left: auto;
  margin-right: auto;
}

.app-control-wrap {
  padding: 8px 10px;
}

.easter-artifact {
  animation: easter-artifact-pulse 1.6s ease-in-out infinite;
}

.easter-artifact--unlocked {
  animation: none;
  color: var(--app-accent-warm);
}

@keyframes easter-artifact-pulse {
  0%, 100% {
    opacity: 0.45;
    transform: scale(1);
  }

  50% {
    opacity: 1;
    transform: scale(1.12);
  }
}

@media (prefers-reduced-motion: reduce) {
  .easter-artifact {
    animation: none;
  }
}
</style>
