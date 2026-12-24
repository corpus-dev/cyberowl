import { defineStore } from 'pinia'
import type { Dark } from 'quasar'
import {
  appearanceThemes,
  getAppearanceTheme,
  normalizeAppearanceThemeId
} from './catalog'

interface AppearanceGuiSettings {
  theme?: string
  newYearUnlocked?: boolean
}

export const useAppearanceStore = defineStore('appearance', {
  state: () => ({
    themeId: normalizeAppearanceThemeId(undefined),
    newYearUnlocked: false
  }),
  getters: {
    currentTheme: (state) => getAppearanceTheme(state.themeId),
    isDarkTheme: (state) => getAppearanceTheme(state.themeId).quasarDark,
    availableThemes: (state) => state.newYearUnlocked
      ? appearanceThemes
      : appearanceThemes.filter((theme) => theme.id !== 'new-year')
  },
  actions: {
    hydrate (gui: AppearanceGuiSettings | undefined) {
      this.newYearUnlocked = gui?.newYearUnlocked === true || gui?.theme === 'new-year'
      this.themeId = normalizeAppearanceThemeId(gui?.theme)
    },
    applyRuntimeAppearance (dark: Dark) {
      dark.set(this.currentTheme.quasarDark)

      const body = document.body
      for (const theme of appearanceThemes) {
        body.classList.toggle(theme.bodyClass, theme.id === this.currentTheme.id)
      }
    },
    async setTheme (themeId: string) {
      this.themeId = normalizeAppearanceThemeId(themeId)
      await window.settingsAPI.gui.setTheme(this.themeId)
    },
    async unlockNewYear () {
      this.newYearUnlocked = true
      await window.settingsAPI.gui.setNewYearUnlocked(true)
      await this.setTheme('new-year')
    },
    async load () {
      const settings = await window.settingsAPI.get()
      this.hydrate(settings.gui)
    }
  }
})
