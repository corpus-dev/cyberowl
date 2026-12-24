import path from 'path'
import { pathToFileURL } from 'url'

/**
 * In dev, app-vite injects QUASAR_APP_URL (the dev-server URL). In prod it is
 * not defined at all, and index.html sits next to electron-main.js — in
 * UnPackaged, and at the root of app.asar when packaged.
 */
export function resolveAppUrl (options: { isDev: boolean, devUrl: string | undefined, mainDir: string }): string | undefined {
  if (options.isDev) {
    return options.devUrl
  }
  return pathToFileURL(path.join(options.mainDir, 'index.html')).toString()
}

/**
 * Icons are copied next to the unpacked main process in dev, but in prod
 * __dirname is resources/app.asar, so they resolve via process.resourcesPath
 * (populated by electron-builder extraResources).
 */
export function resolveIconsDir (options: { isPackaged: boolean, resourcesPath: string, mainDir: string }): string {
  return options.isPackaged
    ? path.join(options.resourcesPath, 'icons')
    : path.join(options.mainDir, 'icons')
}
