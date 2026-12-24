<template>
  <q-card
    flat
    square
    class="fit bg-transparent q-pr-md module-menu-card"
    style="border-right: solid #ccc 1px"
  >
    <q-card-section>
      <div class="text-overline q-mt-md">{{ $t("modules.menu.main") }}</div>
      <q-item
        clickable
        v-ripple
        :aria-current="isPageActive('modules_active') ? 'page' : undefined"
        :class="isPageActive('modules_active') ? ($q.dark.isActive ? 'bg-black' : 'bg-grey-4') : 'selectable_menu'"
        style="border-top: solid #ccc 1px; border-bottom: solid #ccc 1px"
        @click="goToPage('modules_active')"
      >
        <q-item-section>
          <q-item-label class="text-subtitle2 q-pl-xs">{{ $t("modules.menu.active") }}</q-item-label>
        </q-item-section>
      </q-item>

      <div class="text-overline q-mt-md">
        {{ $t("modules.menu.available") }}
      </div>
      <q-item
        clickable
        v-ripple
        :aria-current="isPageActive('modules_mhddosproxy') ? 'page' : undefined"
        :class="isPageActive('modules_mhddosproxy') ? ($q.dark.isActive ? 'bg-black' : 'bg-grey-4') : 'selectable_menu'"
        style="border-bottom: solid #ccc 1px"
        @click="goToPage('modules_mhddosproxy')"
      >
        <q-item-section>
          <q-item-label class="text-subtitle2 q-pl-xs">MHDDOS PROXY</q-item-label>
        </q-item-section>
      </q-item>
      <q-item
        clickable
        v-ripple
        :aria-current="isPageActive('modules_distress') ? 'page' : undefined"
        :class="isPageActive('modules_distress') ? ($q.dark.isActive ? 'bg-black' : 'bg-grey-4') : 'selectable_menu'"
        style="border-bottom: solid #ccc 1px"
        @click="goToPage('modules_distress')"
      >
        <q-item-section>
          <q-item-label class="text-subtitle2 q-pl-xs">DISTRESS</q-item-label>
        </q-item-section>
      </q-item>
    </q-card-section>
  </q-card>
</template>

<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()

function isPageActive (name: string) {
  return (route.name as string).startsWith(name)
}

function goToPage (name: string) {
  router.push({ name })
}
</script>

<style lang="scss" scoped>
.selectable_menu:hover {
  background-color: var(--app-nav-hover-bg);
  cursor: pointer;
}

.module-menu-card {
  container-type: inline-size;
  container-name: module-menu;
}

:deep(.q-item__section) {
  min-width: 0;
  flex: 1 1 auto;
}

:deep(.q-item__label) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: clamp(11px, 5.5cqi, 14px);
  line-height: 1.25;
}

@container module-menu (max-width: 260px) {
  :deep(.q-item__label) {
    overflow: visible;
    text-overflow: clip;
    white-space: normal;
    overflow-wrap: break-word;
    font-size: clamp(10px, 4.5cqi, 12px);
  }
}
</style>
