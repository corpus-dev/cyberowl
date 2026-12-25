import { app, BrowserWindow, dialog, nativeTheme, shell } from 'electron'
import type { App } from 'electron'
import path from 'path'
import os from 'os'
import fs from 'fs'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'

import { handle } from './handlers'
import { showMainWindow } from './handlers/tray'
import { writeStabilityLog } from 'app/lib/utils/stabilityLog'
import { getSavedWindowBounds, persistWindowBounds } from './windowBounds'
import { resolveAppUrl, resolveIconsDir } from './appUrl'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const platform = process.platform || os.platform()

const APP_DISPLAY_NAME = 'Cyber Owl'
const APP_ID = 'cyberowl'
const desktopNameApp = app as App & { setDesktopName?: (name: string) => void }

app.setName(APP_DISPLAY_NAME)
if (platform === 'win32') {
  app.setAppUserModelId(APP_ID)
} else if (platform === 'linux') {
  desktopNameApp.setDesktopName?.(`${APP_ID}.desktop`)
} else if (platform === 'darwin') {
  app.setName(APP_DISPLAY_NAME)
}

try {
  if (platform === 'win32' && nativeTheme.shouldUseDarkColors === true) {
    fs.unlinkSync(
      path.join(app.getPath('userData'), 'DevTools Extensions')
    )
  }
} catch {
  // DevTools Extensions cleanup is best-effort
}

let mainWindow: BrowserWindow | undefined
let isRecoveringRenderer = false
let hasShownRuntimeWarning = false
let isQuitting = false

function serializeErrorForLog (error: unknown) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack
    }
  }

  return error
}

function getWindowDiagnostics (window: BrowserWindow) {
  const webContents = window.webContents

  return {
    bounds: window.getBounds(),
    isVisible: window.isVisible(),
    isFocused: window.isFocused(),
    isMinimized: window.isMinimized(),
    isDestroyed: window.isDestroyed(),
    title: window.getTitle(),
    webContents: {
      id: webContents.id,
      url: webContents.getURL(),
      isLoading: webContents.isLoading(),
      isLoadingMainFrame: webContents.isLoadingMainFrame(),
      isWaitingForResponse: webContents.isWaitingForResponse(),
      isCrashed: webContents.isCrashed(),
      isDestroyed: webContents.isDestroyed(),
      isDevToolsOpened: webContents.isDevToolsOpened(),
      frameRate: webContents.getFrameRate(),
      osProcessId: webContents.getOSProcessId()
    },
    mainProcess: {
      pid: process.pid,
      memoryUsage: process.memoryUsage(),
      uptimeSeconds: process.uptime()
    }
  }
}

async function captureRendererDiagnostics (
  window: BrowserWindow,
  trigger: string,
  level: 'info' | 'warn' | 'error',
  details?: unknown
) {
  const windowDiagnostics = getWindowDiagnostics(window)
  const osProcessId = windowDiagnostics.webContents.osProcessId

  let appMetric: unknown
  try {
    appMetric = app.getAppMetrics().find((metric) => metric.pid === osProcessId)
  } catch (error) {
    appMetric = { failed: true, error: serializeErrorForLog(error) }
  }

  logMainProcessEvent(level, 'renderer-diagnostics', {
    trigger,
    details,
    diagnostics: {
      ...windowDiagnostics,
      rendererProcess: {
        appMetric
      }
    }
  })
}

function logMainProcessEvent (level: 'info' | 'warn' | 'error', origin: string, details?: unknown) {
  try {
    if (level === 'error') {
      console.error(`[main] ${origin}`, details)
    } else if (level === 'warn') {
      console.warn(`[main] ${origin}`, details)
    } else {
      console.log(`[main] ${origin}`, details)
    }
  } catch {
    // stdout/stderr pipe is gone (e.g. window closed) — file log below still runs
  }

  writeStabilityLog({
    level,
    source: 'main',
    event: origin,
    details
  })
}

function getFilePathFromAppUrl (appUrl: string): string | null {
  if (!appUrl.startsWith('file://')) {
    return null
  }

  try {
    return fileURLToPath(appUrl)
  } catch (error) {
    logMainProcessEvent('warn', 'app-url-to-file-path-failed', { appUrl, error })
    return null
  }
}

process.on('uncaughtException', (error) => {
  logMainProcessEvent('error', 'uncaughtException', error)
})

process.on('unhandledRejection', (reason) => {
  logMainProcessEvent('error', 'unhandledRejection', reason)
})

function getRequiredRuntimeRegistryKey () {
  if (platform !== 'win32') {
    return null
  }

  if (process.arch === 'arm64') {
    return 'HKLM\\SOFTWARE\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\arm64'
  }

  return 'HKLM\\SOFTWARE\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\x64'
}

function isRequiredWindowsRuntimeInstalled () {
  const registryKey = getRequiredRuntimeRegistryKey()
  if (!registryKey) {
    return true
  }

  try {
    const output = execFileSync('reg', ['query', registryKey, '/v', 'Installed'], {
      windowsHide: true,
      encoding: 'utf8'
    })

    return /Installed\s+REG_DWORD\s+0x1/i.test(output)
  } catch (error) {
    logMainProcessEvent('warn', 'runtime-registry-check-failed', { registryKey, error })
    return true
  }
}

async function checkWindowsRuntimePrerequisite () {
  if (platform !== 'win32') {
    return
  }

  const installed = isRequiredWindowsRuntimeInstalled()
  logMainProcessEvent(installed ? 'info' : 'warn', installed ? 'runtime-check-passed' : 'runtime-check-missing', {
    arch: process.arch
  })

  if (installed || hasShownRuntimeWarning) {
    return
  }

  hasShownRuntimeWarning = true
  await dialog.showMessageBox({
    type: 'warning',
    title: 'Microsoft Visual C++ Redistributable may be missing',
    message: 'Cyber Owl detected that the required Microsoft Visual C++ runtime may be missing.',
    detail: 'The app was installed, but some modules may fail to start. If you see module startup errors, install the Microsoft Visual C++ Redistributable for this system and restart Cyber Owl.'
  })
}

let restoredBounds: { x?: number; y?: number; width: number; height: number } = { width: 1400, height: 660 }
let boundsSaveTimer: ReturnType<typeof setTimeout> | null = null

function scheduleBoundsSave (win: BrowserWindow) {
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer)
  boundsSaveTimer = setTimeout(() => {
    void persistWindowBounds(
      restoredBounds,
      () => win.isMaximized(),
      () => win.getBounds()
    )
  }, 500)
}

function createWindow () {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return
  }

  const iconsDir = resolveIconsDir({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, mainDir: __dirname })
  let appIcon: string | undefined
  if (platform === 'win32') {
    appIcon = path.join(iconsDir, 'icon.ico')
  } else if (platform === 'linux') {
    appIcon = path.join(iconsDir, '256x256.png')
  }

  // app-vite 3 builds the preload script next to the main process entry
  // (dev: .quasar/electron/, prod: UnPackaged/), so it is resolved relative
  // to this file instead of process.env.QUASAR_ELECTRON_PRELOAD.
  const preloadPath = path.join(__dirname, 'electron-preload.cjs')

  const appUrl = resolveAppUrl({
    isDev: import.meta.env.QUASAR_DEV,
    devUrl: import.meta.env.QUASAR_APP_URL,
    mainDir: __dirname
  })
  if (!appUrl) {
    throw new Error('QUASAR_APP_URL is not defined')
  }

  const filePath = getFilePathFromAppUrl(appUrl)
  if (filePath) {
    logMainProcessEvent('info', 'app-url-file-check', {
      appUrl,
      filePath,
      exists: fs.existsSync(filePath)
    })
  }

  const saved = getSavedWindowBounds()
  restoredBounds = saved.bounds

  const createdWindow = new BrowserWindow({
    icon: appIcon,
    ...saved.bounds,
    useContentSize: true,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: preloadPath
    },
    show: false
  })

  const isAllowedNavigation = (url: string) => {
    if (url === appUrl) {
      return true
    }
    if (appUrl.startsWith('http://') || appUrl.startsWith('https://')) {
      try {
        return new URL(url).origin === new URL(appUrl).origin
      } catch {
        return false
      }
    }
    return url.startsWith('file://')
  }

  createdWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url)) {
      event.preventDefault()
      logMainProcessEvent('warn', 'blocked-navigation', { url })
    }
  })

  createdWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })
  mainWindow = createdWindow
  const createdAt = Date.now()
  logMainProcessEvent('info', 'window-created', { bounds: createdWindow.getBounds() })

  createdWindow.webContents.on('did-finish-load', () => {
    logMainProcessEvent('info', 'did-finish-load', {
      url: createdWindow.webContents.getURL()
    })
  })

  createdWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    logMainProcessEvent('error', 'did-fail-load', {
      errorCode,
      errorDescription,
      validatedURL,
      isMainFrame
    })

    if (isMainFrame) {
      void captureRendererDiagnostics(createdWindow, 'did-fail-load', 'error', {
        errorCode,
        errorDescription,
        validatedURL,
        isMainFrame
      })
    }
  })

  void createdWindow.loadURL(appUrl).catch((error) => {
    logMainProcessEvent('error', 'loadURL failed', {
      error,
      appUrl,
      filePath,
      fileExists: filePath ? fs.existsSync(filePath) : undefined
    })
  })

  if (import.meta.env.QUASAR_DEBUG) {
    createdWindow.webContents.openDevTools()
  }

  createdWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    logMainProcessEvent('error', 'preload-error', {
      preloadPath,
      error: serializeErrorForLog(error)
    })
  })

  createdWindow.webContents.on('console-message', (details) => {
    if (details.level === 'info' || details.level === 'debug') {
      return
    }

    logMainProcessEvent(details.level === 'error' ? 'error' : 'warn', 'renderer-console-message', {
      level: details.level,
      message: details.message,
      line: details.lineNumber,
      sourceId: details.sourceId,
      frame: details.frame?.url
    })
  })

  createdWindow.on('closed', () => {
    logMainProcessEvent('info', 'window-closed', {
      livedForMs: Date.now() - createdAt
    })
    if (mainWindow === createdWindow) {
      mainWindow = undefined
    }
  })

  createdWindow.webContents.on('render-process-gone', (_event, details) => {
    logMainProcessEvent('error', 'render-process-gone', details)
    void captureRendererDiagnostics(createdWindow, 'render-process-gone', 'error', details)
    if (mainWindow !== createdWindow || createdWindow.isDestroyed() || isRecoveringRenderer || isQuitting) {
      return
    }

    isRecoveringRenderer = true
    try {
      const winBounds = createdWindow.getBounds()
      createdWindow.destroy()
      mainWindow = undefined
      createWindow()
      const recoveredWindow = mainWindow as BrowserWindow | undefined
      if (recoveredWindow) {
        recoveredWindow.setBounds(winBounds)
        recoveredWindow.webContents.once('did-finish-load', () => {
          if (!recoveredWindow.isDestroyed()) {
            recoveredWindow.show()
            logMainProcessEvent('warn', 'renderer-recovered', { bounds: winBounds })
          }
        })
        recoveredWindow.webContents.once('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
          logMainProcessEvent('error', 'renderer-recovery-load-failed', {
            bounds: winBounds,
            errorCode,
            errorDescription,
            validatedURL,
            isMainFrame
          })
        })
      }
    } catch (error) {
      logMainProcessEvent('error', 'renderer recovery failed', error)
    } finally {
      isRecoveringRenderer = false
    }
  })

  createdWindow.webContents.on('unresponsive', () => {
    logMainProcessEvent('warn', 'renderer-unresponsive')
    void captureRendererDiagnostics(createdWindow, 'unresponsive', 'warn')
  })

  createdWindow.on('resize', () => {
    if (!createdWindow.isMaximized() && !createdWindow.isDestroyed()) {
      restoredBounds = createdWindow.getBounds()
    }
    scheduleBoundsSave(createdWindow)
  })

  createdWindow.on('move', () => {
    if (!createdWindow.isMaximized() && !createdWindow.isDestroyed()) {
      restoredBounds = createdWindow.getBounds()
    }
    scheduleBoundsSave(createdWindow)
  })

  createdWindow.on('maximize', () => {
    scheduleBoundsSave(createdWindow)
  })

  createdWindow.on('unmaximize', () => {
    scheduleBoundsSave(createdWindow)
  })

  if (saved.maximized) {
    createdWindow.maximize()
  }

  handle(createdWindow)
}

if (!app.requestSingleInstanceLock()) {
  logMainProcessEvent('warn', 'second-instance-lock-failed')
  app.quit()
} else {
  app.on('second-instance', () => {
    logMainProcessEvent('info', 'second-instance-activated')
    showMainWindow(mainWindow)
  })

  if (process.platform === 'win32') {
    app.commandLine.appendSwitch('disable-http-cache')
  }

  app.whenReady().then(async () => {
    logMainProcessEvent('info', 'app-ready')
    try {
      createWindow()
      await checkWindowsRuntimePrerequisite()
    } catch (error) {
      logMainProcessEvent('error', 'createWindow failed', error)
    }
  }).catch((error) => {
    logMainProcessEvent('error', 'app.whenReady failed', error)
  })

  app.on('window-all-closed', () => {
    logMainProcessEvent('info', 'window-all-closed')
    if (isRecoveringRenderer) {
      logMainProcessEvent('info', 'window-all-closed ignored during renderer recovery')
      return
    }

    if (platform !== 'darwin') {
      app.quit()
    }
  })

  app.on('before-quit', () => {
    isQuitting = true
    logMainProcessEvent('info', 'before-quit')
  })

  app.on('activate', () => {
    if (mainWindow === undefined) {
      try {
        createWindow()
      } catch (error) {
        logMainProcessEvent('error', 'activate -> createWindow failed', error)
      }
    } else {
      showMainWindow(mainWindow)
    }
  })
}
