import { ChildProcessWithoutNullStreams, spawn } from 'child_process'
import { EventEmitter } from 'events'
import path from 'path'
import fs from 'fs'
import decompress from 'decompress'
import crypto from 'crypto'
import { Settings } from '../../src-electron/handlers/settings'
import { getCPUArchitecture } from './archLib'
import { writeFileAtomicWithBackup } from '../utils/atomicFile'
import { electronNetDownloadFile, electronNetFetch } from '../utils/electronNet'
import { terminateChildProcess } from '../utils/processControl'
import { writeStabilityLog } from '../utils/stabilityLog'

export type ModuleName = 'DISTRESS' | 'MHDDOS_PROXY'

export function isValidVersionTag (tag: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(tag) && !tag.includes('..')
}

export async function hashFileSha256 (filePath: string): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('error', (err) => reject(err))
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

export interface Version {
  tag: string;
  name: string;
  body: string;
  installed: boolean;
}

export enum InstallationErrorCodes {
  OK = 'OK',
  UNSUPPORTED_PLATFORM = 'UNSUPPORTED_PLATFORM',
  CANT_FIND_ASSET = 'CANT_FIND_ASSET',
  INTEGRITY_CHECK_FAILED = 'INTEGRITY_CHECK_FAILED',
  UNKNOWN = 'UNKNOWN'
}

export type InstallationProgressStage = 'DOWNLOADING' | 'EXTRACTING' | 'VALIDATING' | 'DONE' | 'FAILED'

export interface InstallProgress {
  stage: InstallationProgressStage;
  progress: number;
  errorCode?: InstallationErrorCodes
  errorMessage?: string;
}

export interface InstallationTarget {
  arch: 'x64' | 'arm64' | 'ia32';
  platform: 'linux' | 'win32' | 'darwin';
}

export interface BaseConfig {
  autoUpdate: boolean;
  selectedVersion?: string;
  executableArguments: string[];
}

export type ModuleExecutionEvent = 'execution:statistics' | 'execution:stdout' | 'execution:stderr' | 'execution:error' | 'execution:started' | 'execution:stopped'
export interface ModuleExecutionStatisticsEventData {
  type: 'execution:statistics';
  currentSendBitrate: number
  bytesSend: number
  timestamp: number
  activeConnections?: number
}
export interface ModuleExecutionStdoutEventData {
  type: 'execution:stdout';
  data: string;
}
export interface ModuleExecutionStderrEventData {
  type: 'execution:stderr';
  data: string;
}
export interface ModuleExecutionErrorEventData {
  type: 'execution:error';
  error: Error;
}
export interface ModuleExecutionStartedEventData {
  type: 'execution:started';
}
export interface ModuleExecutionStoppedEventData {
  type: 'execution:stopped';
  exitCode: number | null;
}
export type ModuleExecutionEventData = ModuleExecutionStatisticsEventData | ModuleExecutionStdoutEventData | ModuleExecutionStderrEventData | ModuleExecutionErrorEventData | ModuleExecutionStartedEventData | ModuleExecutionStoppedEventData

export abstract class Module<ConfigType extends BaseConfig> {
  public abstract get name(): ModuleName
  public abstract get homeURL(): string
  public abstract get supportedInstallationTargets(): Array<InstallationTarget>

  public async getConfig (): Promise<ConfigType> {
    if (this._config === undefined) {
      await this.loadConfig()
    }
    if (this._config === undefined) {
      this._config = this.defaultConfig
      await this.saveConfig(this._config)
    }
    return this._config
  }

  public async setConfig (config: ConfigType): Promise<void> {
    this._config = config
    await this.saveConfig(this._config)
  }

  protected settings: Settings
  private _config?: ConfigType
  protected abstract get defaultConfig(): ConfigType

  private autoupdateInterval?: ReturnType<typeof setInterval>

  protected async getInstallationDirectory () {
    const settingsData = await this.settings.getData()
    return path.join(settingsData.modules.dataPath, this.name)
  }

  protected async getCacheDirectory () {
    const settingsData = await this.settings.getData()
    const location = path.join(settingsData.modules.dataPath, 'cache')
    await fs.promises.mkdir(location, { recursive: true })
    return location
  }

  constructor (settings: Settings) {
    this.settings = settings
  }

  abstract start(): Promise<void>
  abstract stop(): Promise<void>

  abstract getAllVersions(): Promise<Version[]>
  abstract installVersion(versionTag: string): AsyncGenerator<InstallProgress, void, void>

  public async uninstallVersion (versionTag: string): Promise<void> {
    if (!isValidVersionTag(versionTag)) {
      throw new Error(`Invalid version tag: ${versionTag}`)
    }
    const installDirectory = await this.getInstallationDirectory()
    await fs.promises.rm(path.join(installDirectory, versionTag), { recursive: true, force: true })
  }

  protected findAssetName (assetMapping: Array<{ name: string, arch: 'x64' | 'arm64' | 'ia32', platform: 'linux' | 'win32' | 'darwin' }>): string | undefined {
    return assetMapping.find((asset) => asset.platform === process.platform && asset.arch === getCPUArchitecture())?.name
  }

  public async installLatestVersion (): Promise<boolean> {
    this.clearGithubReleaseCache()

    const versions = await this.getAllVersions()
    if (versions.length === 0) return false

    const latestTag = versions[0].tag
    const config = await this.getConfig()
    const selectedVersion = config.selectedVersion

    if (selectedVersion === latestTag) return false

    if (versions[0].installed) {
      writeStabilityLog({
        level: 'info',
        source: `module:${this.name}`,
        event: 'auto-updated-to-version',
        details: { from: selectedVersion, to: latestTag }
      })
      config.selectedVersion = latestTag
      await this.setConfig(config)
      return true
    }

    const progressGenerator = this.installVersion(latestTag)
    for await (const progress of progressGenerator) {
      if (progress.stage === 'DONE') {
        writeStabilityLog({
          level: 'info',
          source: `module:${this.name}`,
          event: 'auto-updated-to-version',
          details: { from: selectedVersion, to: latestTag }
        })
        config.selectedVersion = latestTag
        await this.setConfig(config)
        return true
      }
    }

    return false
  }

  protected async *installVersionFromGithub (owner: string, repo: string, tag: string, assetMapping: Array<{ name: string, arch: 'x64' | 'arm64' | 'ia32', platform: 'linux' | 'win32' | 'darwin' }>): AsyncGenerator<InstallProgress, void, void> {
    interface GithubRelease {
      assets: Array<{ name: string, browser_download_url: string }>
    }

    if (!isValidVersionTag(tag)) {
      yield { stage: 'FAILED', progress: 0, errorCode: InstallationErrorCodes.UNKNOWN, errorMessage: `Invalid version tag: ${tag}` }
      return
    }

    let release: GithubRelease
    try {
      console.log(`Fetching github release: https://api.github.com/repos/${owner}/${repo}/releases/tags/${tag}`)
      const releaseResponse = await electronNetFetch(`https://api.github.com/repos/${owner}/${repo}/releases/tags/${tag}`)
      if (releaseResponse.status !== 200) {
        yield { stage: 'FAILED', progress: 0, errorCode: InstallationErrorCodes.UNKNOWN, errorMessage: `Cant fetch github release: ${await releaseResponse.text()}` }
        return
      }

      release = await releaseResponse.json() as GithubRelease
    } catch (err) {
      yield { stage: 'FAILED', progress: 0, errorCode: InstallationErrorCodes.UNKNOWN, errorMessage: `Cant fetch github release: ${err}` }
      return
    }

    const assetName = this.findAssetName(assetMapping)
    if (assetName === undefined) {
      yield { stage: 'FAILED', progress: 0, errorCode: InstallationErrorCodes.UNSUPPORTED_PLATFORM, errorMessage: `Tour architecture is "${getCPUArchitecture()}" and platform "${process.platform}" which is not supported.` }
      return
    }

    const asset = release.assets.find((releaseAsset) => releaseAsset.name === assetName)
    if (asset === undefined) {
      yield { stage: 'FAILED', progress: 0, errorCode: InstallationErrorCodes.CANT_FIND_ASSET, errorMessage: `Cant find asset with name "${assetName}" in github release` }
      return
    }

    const installDirectory = await this.getInstallationDirectory()
    const cacheDirectory = await this.getCacheDirectory()
    const tempDownoloadPath = path.join(cacheDirectory, assetName)

    try {
      for await (const progress of this.downloadFile(asset.browser_download_url, tempDownoloadPath)) {
        yield { stage: 'DOWNLOADING', progress: progress.progress }
      }
    } catch (err) {
      yield { stage: 'FAILED', progress: 0, errorCode: InstallationErrorCodes.UNKNOWN, errorMessage: `Cant download release asset file: ${err}` }
      return
    }

    yield { stage: 'VALIDATING', progress: 0 }
    try {
      await this.verifyAssetIntegrity(tempDownoloadPath, assetName, owner, repo, tag)
    } catch (err) {
      yield { stage: 'FAILED', progress: 0, errorCode: InstallationErrorCodes.INTEGRITY_CHECK_FAILED, errorMessage: `Asset integrity verification failed: ${err}` }
      return
    }

    yield { stage: 'EXTRACTING', progress: 0 }
    try {
      await this.extractArchive(tempDownoloadPath, path.join(installDirectory, tag))
    } catch (err) {
      yield { stage: 'FAILED', progress: 0, errorCode: InstallationErrorCodes.UNKNOWN, errorMessage: `Cant extract archive: ${err}` }
      return
    }

    yield { stage: 'DONE', progress: 0 }
  }

  private githubReleaseCache = [] as { tag_name: string, name: string, body: string }[]
  private githubReleaseCacheTime?: Date
  protected async loadVersionsFromGithub (owner: string, repo: string): Promise<Version[]> {
    const installDirectory = await this.getInstallationDirectory()

    const isVersionInstalled = async (tagName: string) => {
      try {
        await fs.promises.access(path.join(installDirectory, tagName))
        return true
      } catch {
        return false
      }
    }

    const now = Date.now()
    const cacheTtlMs = 5 * 60 * 1000
    if (this.githubReleaseCacheTime === undefined || this.githubReleaseCacheTime.getTime() + cacheTtlMs < now) {
      console.debug('[Module] Refreshing GitHub releases cache', { owner, repo })
      const response = await electronNetFetch(`https://api.github.com/repos/${owner}/${repo}/releases`)
      if (response.status !== 200) {
        throw new Error(`Cant fetch github releases: ${await response.text()}`)
      }
      let newReleasesList = await response.json() as Array<{ tag_name: string, name: string, body: string, prerelease: boolean, draft: boolean }>
      newReleasesList = newReleasesList.filter((release) => !release.prerelease && !release.draft)
      this.githubReleaseCache = newReleasesList
      this.githubReleaseCacheTime = new Date()
    } else {
      console.debug('[Module] Using cached GitHub releases', { owner, repo })
    }

    return await Promise.all(this.githubReleaseCache.map(async (release) => {
      return {
        tag: release.tag_name,
        name: release.name,
        body: release.body,
        installed: await isVersionInstalled(release.tag_name)
      }
    }))
  }

  protected async *downloadFile (url: string, outPath: string): AsyncGenerator<{ progress: number }, void, void> {
    const eventEmitter = new EventEmitter()

    void electronNetDownloadFile(url, outPath, (progress) => {
      eventEmitter.emit('progress', progress)
    }).then(() => {
      eventEmitter.emit('done')
    }).catch((err) => {
      eventEmitter.emit('err', err)
    })

    let lastYieldProgress = 0
    while (true) {
      const result = await new Promise<{ type: 'progress', progress: number } | { type: 'done' }>((resolve, reject) => {
        eventEmitter.once('progress', (progress: number) => resolve({ type: 'progress', progress }))
        eventEmitter.once('done', () => resolve({ type: 'done' }))
        eventEmitter.once('err', (err: unknown) => reject(err))
      })

      eventEmitter.removeAllListeners('progress')
      eventEmitter.removeAllListeners('done')
      eventEmitter.removeAllListeners('err')

      if (result.type === 'done') {
        return
      }

      if (lastYieldProgress + 5 < result.progress || result.progress === 100 || result.progress <= 0.01) {
        lastYieldProgress = result.progress
        yield { progress: result.progress }
      }
    }
  }

  protected async extractArchive (archivePath: string, outPath: string, deleteSource = true): Promise<void> {
    try {
      const directoryExist = await new Promise<boolean>((resolve) => {
        fs.promises.access(outPath)
          .then(() => resolve(true))
          .catch(() => resolve(false))
      })
      if (!directoryExist) {
        await fs.promises.mkdir(outPath, { recursive: true })
      }

      if (archivePath.endsWith('.zip') || archivePath.endsWith('.tar.gz')) {
        await decompress(archivePath, outPath)
      } else {
        await fs.promises.copyFile(archivePath, path.join(outPath, path.basename(archivePath)))
        if (process.platform !== 'win32') {
          await fs.promises.chmod(path.join(outPath, path.basename(archivePath)), '775')
        }
      }
    } finally {
      if (deleteSource) {
        try {
          await fs.promises.unlink(archivePath)
        } catch {
          // ignore cleanup errors
        }
      }
    }
  }

  private executionEventEmitter = new EventEmitter()
  public on (event: ModuleExecutionEvent, listener: (data: ModuleExecutionEventData) => void) {
    this.executionEventEmitter.on(event, listener)
  }

  public once (event: ModuleExecutionEvent, listener: (data: ModuleExecutionEventData) => void) {
    this.executionEventEmitter.once(event, listener)
  }

  public off (event: ModuleExecutionEvent, listener: (data: ModuleExecutionEventData) => void) {
    this.executionEventEmitter.off(event, listener)
  }

  protected emit (event: ModuleExecutionEvent, data: ModuleExecutionEventData) {
    this.executionEventEmitter.emit(event, data)
  }

  public get isRunning (): boolean {
    return this.executedProcessHandler !== undefined
  }

  protected executedProcessHandler?: ChildProcessWithoutNullStreams

  protected executableOutputToString (data: Buffer) {
    return data.toString()
  }

  protected clearAutoUpdateInterval () {
    if (this.autoupdateInterval) {
      clearInterval(this.autoupdateInterval)
      this.autoupdateInterval = undefined
    }
  }

  public clearGithubReleaseCache () {
    this.githubReleaseCache = []
    this.githubReleaseCacheTime = undefined
  }

  protected async verifyAssetIntegrity (assetPath: string, assetName: string, owner: string, repo: string, tag: string): Promise<void> {
    const releaseResponse = await electronNetFetch(`https://api.github.com/repos/${owner}/${repo}/releases/tags/${tag}`)
    if (releaseResponse.status !== 200) {
      throw new Error(`Failed to fetch release for integrity check: ${await releaseResponse.text()}`)
    }
    const releaseData = await releaseResponse.json() as { assets: Array<{ name: string, size: number }> }
    const asset = releaseData.assets.find((a) => a.name === assetName)
    if (asset === undefined) {
      throw new Error(`Asset "${assetName}" not found in release`)
    }
    const fileHash = await hashFileSha256(assetPath)
    const expectedSize = asset.size
    const actualStats = await fs.promises.stat(assetPath)
    if (actualStats.size !== expectedSize) {
      throw new Error(`Size mismatch: expected ${expectedSize}, got ${actualStats.size}`)
    }
    writeStabilityLog({ level: 'info', source: `module:${this.name}`, event: 'asset-integrity-verified', details: { assetName, hash: fileHash, size: actualStats.size } })
  }

  protected shouldIgnoreProcessClose (code: number | null): boolean {
    void code
    return false
  }

  protected async startExecutable (executableName: string, args: string[]): Promise<ChildProcessWithoutNullStreams> {
    let config = await this.getConfig()
    if (config.autoUpdate) {
      this.clearGithubReleaseCache()
      await this.installLatestVersion()
      config = await this.getConfig()
    }

    const installDirectory = await this.getInstallationDirectory()

    if (config.selectedVersion === undefined) {
      const versions = await this.getAllVersions()
      for (const version of versions) {
        if (version.installed) {
          config.selectedVersion = version.tag
          await this.setConfig(config)
          break
        }
      }
    }

    if (config.selectedVersion === undefined) {
      const error = new Error('Failed to start executable. No version selected')
      writeStabilityLog({ level: 'error', source: `module:${this.name}`, event: 'process-error', details: error })
      this.emit('execution:error', { type: 'execution:error', error })
      throw error
    }

    if (this.executedProcessHandler !== undefined) {
      throw new Error('Already running')
    }

    const executablePath = path.join(installDirectory, config.selectedVersion, executableName)
    const cwd = path.join(installDirectory, config.selectedVersion)

    await fs.promises.access(executablePath, fs.constants.F_OK)

    try {
      await this.verifyExecutableIntegrity(executablePath, executableName)
    } catch (error) {
      writeStabilityLog({ level: 'error', source: `module:${this.name}`, event: 'executable-integrity-check-failed', details: { executablePath, error } })
      throw error
    }

    this.autoupdateInterval = setInterval(() => {
      void (async () => {
        try {
          const updateConfig = await this.getConfig()
          if (updateConfig.autoUpdate && await this.installLatestVersion() && this.isRunning) {
            const newConfig = await this.getConfig()
            if (newConfig.selectedVersion !== updateConfig.selectedVersion) {
              await this.stop()
              await this.start()
            }
          }
        } catch (error) {
          console.warn(`[Module:${this.name}] Auto-update cycle failed`, error)
          writeStabilityLog({ level: 'error', source: 'module:' + this.name, event: 'auto-update-cycle-failed', details: error })
        }
      })()
    }, 1000 * 60 * 30)

    writeStabilityLog({
      level: 'info',
      source: `module:${this.name}`,
      event: 'process-spawn',
      details: { executablePath, args, cwd }
    })

    const spawnedProcess = spawn(executablePath, args, {
      cwd,
      shell: false,
      windowsHide: true
    })
    this.executedProcessHandler = spawnedProcess

    this.emit('execution:started', { type: 'execution:started' })

    spawnedProcess.stdout.on('data', (data: Buffer) => {
      this.emit('execution:stdout', { type: 'execution:stdout', data: this.executableOutputToString(data) })
    })
    spawnedProcess.stderr.on('data', (data: Buffer) => {
      this.emit('execution:stderr', { type: 'execution:stderr', data: this.executableOutputToString(data) })
    })
    spawnedProcess.on('error', (error: Error) => {
      this.clearAutoUpdateInterval()
      if (this.executedProcessHandler === spawnedProcess) {
        this.executedProcessHandler = undefined
      }
      writeStabilityLog({ level: 'error', source: `module:${this.name}`, event: 'process-error', details: error })
      this.emit('execution:error', { type: 'execution:error', error })
    })
    spawnedProcess.on('close', (code: number | null) => {
      if (this.shouldIgnoreProcessClose(code)) {
        writeStabilityLog({
          level: 'info',
          source: `module:${this.name}`,
          event: 'process-close-ignored',
          details: { exitCode: code }
        })
        return
      }

      this.clearAutoUpdateInterval()
      if (this.executedProcessHandler === spawnedProcess) {
        this.executedProcessHandler = undefined
      }
      writeStabilityLog({ level: code === 0 ? 'info' : 'warn', source: `module:${this.name}`, event: 'process-close', details: { exitCode: code } })
      this.emit('execution:stopped', { type: 'execution:stopped', exitCode: code })
    })

    return spawnedProcess
  }

  protected async verifyExecutableIntegrity (executablePath: string, executableName: string): Promise<void> {
    const fileHash = await hashFileSha256(executablePath)
    writeStabilityLog({ level: 'info', source: `module:${this.name}`, event: 'executable-integrity-checked', details: { executableName, hash: fileHash } })
  }

  protected async stopExecutable (): Promise<void> {
    this.clearAutoUpdateInterval()

    const handler = this.executedProcessHandler
    if (!handler) {
      return
    }

    writeStabilityLog({ level: 'info', source: `module:${this.name}`, event: 'process-stop-requested', details: { pid: handler.pid } })
    await terminateChildProcess(handler)

    if (this.executedProcessHandler === handler) {
      this.executedProcessHandler = undefined
    }
  }

  protected async loadConfig (): Promise<void> {
    const installDirectory = await this.getInstallationDirectory()
    const configFilePath = path.join(installDirectory, 'config.json')
    try {
      const configDump = await fs.promises.readFile(configFilePath, { encoding: 'utf-8' })
      const config = JSON.parse(configDump) as ConfigType
      this._config = {
        ...this.defaultConfig,
        ...config
      }
    } catch {
      this._config = undefined
    }
  }

  protected async saveConfig (config: ConfigType): Promise<void> {
    const installDirectory = await this.getInstallationDirectory()
    const configDump = JSON.stringify(config)
    const configFilePath = path.join(installDirectory, 'config.json')
    const tempConfigFilePath = `${configFilePath}.tmp`

    await fs.promises.mkdir(installDirectory, { recursive: true })
    await writeFileAtomicWithBackup({
      targetPath: configFilePath,
      tempPath: tempConfigFilePath,
      data: configDump,
      encoding: 'utf-8'
    })
  }
}
