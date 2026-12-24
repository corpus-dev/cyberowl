// app-vite 3 injects these as `import.meta.env` defines into the
// Electron main process build (replacing the old process.env entries:
// QUASAR_ELECTRON_PRELOAD / APP_URL / DEBUGGING).
// QUASAR_APP_URL is only defined in dev; in prod the app loads index.html
// from next to electron-main.js (see resolveAppUrl in appUrl.ts).
interface ImportMetaEnv {
  readonly QUASAR_APP_URL?: string
  readonly QUASAR_DEBUG: boolean
  readonly QUASAR_DEV: boolean
}
