// app-vite 3 injects these as `import.meta.env` defines into the
// Electron main process build (replacing the old process.env entries:
// QUASAR_ELECTRON_PRELOAD / APP_URL / DEBUGGING).
interface ImportMetaEnv {
  readonly QUASAR_APP_URL: string
  readonly QUASAR_DEBUG: boolean
}
