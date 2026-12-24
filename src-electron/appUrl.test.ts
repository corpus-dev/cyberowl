import { describe, it, expect } from 'vitest'
import path from 'path'
import { fileURLToPath } from 'url'
import { resolveAppUrl, resolveIconsDir } from './appUrl'

describe('resolveAppUrl', () => {
  it('returns the dev-server URL in dev', () => {
    expect(resolveAppUrl({
      isDev: true,
      devUrl: 'http://localhost:9300/',
      mainDir: 'D:\\app\\.quasar\\electron'
    })).toBe('http://localhost:9300/')
  })

  it('returns undefined in dev when QUASAR_APP_URL is missing', () => {
    expect(resolveAppUrl({
      isDev: true,
      devUrl: undefined,
      mainDir: 'D:\\app\\.quasar\\electron'
    })).toBeUndefined()
  })

  it('builds a file URL next to the main process in prod, ignoring any dev URL', () => {
    const mainDir = path.resolve('app', 'dist', 'electron', 'UnPackaged')
    const url = resolveAppUrl({
      isDev: false,
      devUrl: 'http://localhost:9300/',
      mainDir
    })

    expect(url).toBeDefined()
    expect(fileURLToPath(url as string)).toBe(path.join(mainDir, 'index.html'))
    expect(url).not.toContain('localhost')
  })

  it('resolves index.html inside app.asar when packaged', () => {
    const mainDir = path.resolve('C:', 'Program Files', 'cyberowl', 'resources', 'app.asar')
    const url = resolveAppUrl({
      isDev: false,
      devUrl: undefined,
      mainDir
    })

    expect(fileURLToPath(url as string)).toBe(path.join(mainDir, 'index.html'))
  })
})

describe('resolveIconsDir', () => {
  it('uses process.resourcesPath when packaged', () => {
    expect(resolveIconsDir({
      isPackaged: true,
      resourcesPath: 'C:\\Program Files\\cyberowl\\resources',
      mainDir: 'C:\\Program Files\\cyberowl\\resources\\app.asar'
    })).toBe(path.join('C:\\Program Files\\cyberowl\\resources', 'icons'))
  })

  it('uses the main process directory in dev', () => {
    expect(resolveIconsDir({
      isPackaged: false,
      resourcesPath: '',
      mainDir: 'D:\\app\\.quasar\\electron'
    })).toBe(path.join('D:\\app\\.quasar\\electron', 'icons'))
  })
})
