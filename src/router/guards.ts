import type { RouteLocationNormalized } from 'vue-router'

let cachedDoneSettings: Awaited<ReturnType<typeof window.settingsAPI.get>> | undefined

export async function bootstrapGuard (to: RouteLocationNormalized, from: RouteLocationNormalized) {
  try {
    const settings = cachedDoneSettings ?? await window.settingsAPI.get()
    if (settings.bootstrap.step === 'DONE') {
      cachedDoneSettings = settings
    } else {
      cachedDoneSettings = undefined
    }
    if (settings.bootstrap.step !== 'DONE') {
      return { name: 'bootstrap' }
    }
  } catch (error) {
    console.error('[router] bootstrapGuard failed', error)
    await window.helpersAPI.logRendererEvent('bootstrap-guard-failed', {
      to: to.fullPath,
      from: from.fullPath,
      error
    })
  }

  return undefined
}
