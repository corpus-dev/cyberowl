import { describe, it, expect, vi } from 'vitest'

// updater.ts instantiates autoUpdater at module load; electron.app is
// unavailable in the node test environment.
vi.mock('electron-updater', () => ({ default: { autoUpdater: {} } }))
vi.mock('../../lib/utils/electronNet', () => ({ electronNetFetch: vi.fn() }))

import { pickUpdateAsset } from './updater'

const assets = [
  { name: 'cyberowl-win.exe', size: 90000000 },
  { name: 'cyberowl-win-x64.exe', size: 45000000 },
  { name: 'cyberowl-win-arm64.exe', size: 46000000 },
  { name: 'latest.yml', size: 300 }
]

describe('pickUpdateAsset', () => {
  it('prefers the arch-specific installer over the combined one', () => {
    expect(pickUpdateAsset(assets, 'x64')?.name).toBe('cyberowl-win-x64.exe')
    expect(pickUpdateAsset(assets, 'arm64')?.name).toBe('cyberowl-win-arm64.exe')
  })

  it('falls back to any asset whose name contains the arch', () => {
    expect(pickUpdateAsset([{ name: 'setup-ia32.exe', size: 1 }], 'ia32')?.name).toBe('setup-ia32.exe')
  })

  it('returns undefined when no asset matches the arch', () => {
    expect(pickUpdateAsset(assets, 'ia32')).toBeUndefined()
  })
})
