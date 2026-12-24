import { NavigationGuardNext, RouteLocationNormalized } from 'vue-router'

let cachedDoneSettings: Awaited<ReturnType<typeof window.settingsAPI.get>> | undefined

export async function bootstrapGuard (to: RouteLocationNormalized, from: RouteLocationNormalized, next: NavigationGuardNext) {
  try {
    const settings = cachedDoneSettings ?? await window.settingsAPI.get()
    if (settings.bootstrap.step === 'DONE') {
      cachedDoneSettings = settings
    } else {
      cachedDoneSettings = undefined
    }
    if (settings.bootstrap.step !== 'DONE') {
      return next({ name: 'bootstrap' })
    }
  } catch (error) {
    console.error('[router] bootstrapGuard failed', error)
    await window.helpersAPI.logRendererEvent('bootstrap-guard-failed', {
      to: to.fullPath,
      from: from.fullPath,
      error
    })
  }

  return next()
}
