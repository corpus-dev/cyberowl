import { describe, it, expect } from 'vitest'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  isValidVersionTag,
  hashFileSha256,
  Module,
  Version,
  InstallProgress,
  BaseConfig
} from './module'
import type { Settings } from '../../src-electron/handlers/settings'

describe('isValidVersionTag', () => {
  it('accepts typical release tags', () => {
    expect(isValidVersionTag('v1.0.5')).toBe(true)
    expect(isValidVersionTag('1.2.3')).toBe(true)
    expect(isValidVersionTag('2024.01.01')).toBe(true)
    expect(isValidVersionTag('v1.0.5-beta.1')).toBe(true)
  })

  it('rejects path traversal and empty values', () => {
    expect(isValidVersionTag('')).toBe(false)
    expect(isValidVersionTag('../evil')).toBe(false)
    expect(isValidVersionTag('a/b')).toBe(false)
    expect(isValidVersionTag('a\\b')).toBe(false)
    expect(isValidVersionTag('..')).toBe(false)
    expect(isValidVersionTag('v1..2')).toBe(false)
    expect(isValidVersionTag('.hidden')).toBe(false)
    expect(isValidVersionTag(' v1.0.0')).toBe(false)
  })
})

describe('hashFileSha256', () => {
  it('computes the SHA-256 hex digest of file contents', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cyberowl-hash-'))
    const file = path.join(dir, 'sample.bin')
    await fs.promises.writeFile(file, 'known content')

    const expected = crypto.createHash('sha256').update('known content').digest('hex')
    await expect(hashFileSha256(file)).resolves.toBe(expected)
    await expect(hashFileSha256(path.join(dir, 'missing.bin'))).rejects.toThrow()
  })
})

type TestConfig = BaseConfig & { marker?: string }

class TestModule extends Module<TestConfig> {
  public versions: Version[] = []
  public installResult: InstallProgress[] = [{ stage: 'DONE', progress: 0 }]
  public installCalls = 0

  public get name () { return 'DISTRESS' as const }
  public get homeURL () { return 'https://example.invalid' }
  public get supportedInstallationTargets () { return [] }

  protected get defaultConfig (): TestConfig {
    return { autoUpdate: true, executableArguments: [] }
  }

  async start (): Promise<void> {}
  async stop (): Promise<void> {}
  async getAllVersions (): Promise<Version[]> { return this.versions }
  async * installVersion (versionTag: string): AsyncGenerator<InstallProgress, void, void> {
    void versionTag
    this.installCalls++
    yield* this.installResult
  }
}

async function makeModule () {
  const dataPath = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cyberowl-module-'))
  const settings = { getData: async () => ({ modules: { dataPath } }) } as unknown as Settings
  return new TestModule(settings)
}

describe('Module.installLatestVersion', () => {
  it('returns false when there are no versions', async () => {
    const mod = await makeModule()
    await expect(mod.installLatestVersion()).resolves.toBe(false)
  })

  it('returns false when the selected version is already the latest', async () => {
    const mod = await makeModule()
    await mod.setConfig({ autoUpdate: true, executableArguments: [], selectedVersion: 'v2.0.0' })
    mod.versions = [{ tag: 'v2.0.0', name: 'v2', body: '', installed: true }]
    await expect(mod.installLatestVersion()).resolves.toBe(false)
    expect(mod.installCalls).toBe(0)
  })

  it('switches to an already-installed latest version without downloading', async () => {
    const mod = await makeModule()
    await mod.setConfig({ autoUpdate: true, executableArguments: [], selectedVersion: 'v1.0.0' })
    mod.versions = [
      { tag: 'v2.0.0', name: 'v2', body: '', installed: true },
      { tag: 'v1.0.0', name: 'v1', body: '', installed: true }
    ]
    await expect(mod.installLatestVersion()).resolves.toBe(true)
    expect(mod.installCalls).toBe(0)
    await expect(mod.getConfig()).resolves.toMatchObject({ selectedVersion: 'v2.0.0' })
  })

  it('installs the latest version and switches to it on DONE', async () => {
    const mod = await makeModule()
    await mod.setConfig({ autoUpdate: true, executableArguments: [], selectedVersion: 'v1.0.0' })
    mod.versions = [{ tag: 'v2.0.0', name: 'v2', body: '', installed: false }]
    await expect(mod.installLatestVersion()).resolves.toBe(true)
    expect(mod.installCalls).toBe(1)
    await expect(mod.getConfig()).resolves.toMatchObject({ selectedVersion: 'v2.0.0' })
  })

  it('keeps the old version when installation fails', async () => {
    const mod = await makeModule()
    await mod.setConfig({ autoUpdate: true, executableArguments: [], selectedVersion: 'v1.0.0' })
    mod.installResult = [{ stage: 'FAILED', progress: 0, errorMessage: 'network' }]
    mod.versions = [{ tag: 'v2.0.0', name: 'v2', body: '', installed: false }]
    await expect(mod.installLatestVersion()).resolves.toBe(false)
    await expect(mod.getConfig()).resolves.toMatchObject({ selectedVersion: 'v1.0.0' })
  })
})
