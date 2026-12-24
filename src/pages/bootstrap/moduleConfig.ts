import { Platform } from 'quasar'

import { Config as DistressConfig } from 'lib/module/distress'
import { Config as MHDDOSProxyConfig } from 'lib/module/mhddosproxy'
import { InstallProgress, ModuleName } from 'app/lib/module/module'

export enum Preset {
    GOVERNMENT_AGENCY = 'GOVERNMENT_AGENCY',
    LAPTOP = 'LAPTOP',
    COMFORT = 'COMFORT',
    NORMAL = 'NORMAL',
    MAX = 'MAX',
}

function selectRandomModuleWithWeight (): ModuleName {
  const modules = [
    { name: 'DISTRESS' as ModuleName, weight: 2 }
  ]

  if (Platform.is.win || Platform.is.linux) {
    modules.push({ name: 'MHDDOS_PROXY' as ModuleName, weight: 2 })
  }

  const totalWeight = modules.reduce((acc, module) => acc + module.weight, 0)
  const randomNumber = Math.random() * totalWeight
  let accumulatedWeight = 0

  for (const module of modules) {
    accumulatedWeight += module.weight
    if (accumulatedWeight > randomNumber) {
      return module.name
    }
  }

  return 'DISTRESS'
}

async function installModule (moduleName: ModuleName, mhddosProxyConfig: MHDDOSProxyConfig, distressConfig: DistressConfig, callback: (progress: InstallProgress) => void) {
  const versions = await window.modulesAPI.getAllVersions(moduleName)
  const tag = versions[0]?.tag
  if (!tag) {
    throw new Error(`No versions available for ${moduleName}`)
  }
  let installationError: string | undefined

  await window.modulesAPI.installVersion(moduleName, tag, (progress) => {
    callback(progress)
    if (progress.errorMessage) {
      installationError = progress.errorMessage
    }
  })

  if (installationError) {
    throw new Error(installationError)
  }

  switch (moduleName) {
    case 'MHDDOS_PROXY':
      mhddosProxyConfig.selectedVersion = tag
      await window.modulesAPI.setConfig(moduleName, mhddosProxyConfig)
      break
    case 'DISTRESS':
      distressConfig.selectedVersion = tag
      await window.modulesAPI.setConfig(moduleName, distressConfig)
      break
  }
}

async function getDefaultConfigs () {
    interface ret {
        mhddosProxyConfig: MHDDOSProxyConfig
        distressConfig: DistressConfig
    }

    const mhddosProxyConfig = await window.modulesAPI.getConfig('MHDDOS_PROXY')
    const distressConfig = await window.modulesAPI.getConfig('DISTRESS')

    return { mhddosProxyConfig, distressConfig } as ret
}

interface PresetOverrides {
  distressConcurrency?: number
  mhddosCopies?: number
  mhddosThreads?: number
}

const PRESETS: Record<Preset, PresetOverrides> = {
  [Preset.GOVERNMENT_AGENCY]: { distressConcurrency: 212, mhddosCopies: 1, mhddosThreads: 160 },
  [Preset.LAPTOP]: { distressConcurrency: 1280, mhddosCopies: 1, mhddosThreads: 1024 },
  [Preset.COMFORT]: { distressConcurrency: 1512, mhddosCopies: 1, mhddosThreads: 1280 },
  [Preset.NORMAL]: {},
  [Preset.MAX]: { distressConcurrency: 65534, mhddosCopies: 0, mhddosThreads: 0 }
}

export async function configure (preset: Preset, callback: (progress: InstallProgress) => void) {
  const overrides = PRESETS[preset]
  if (!overrides) {
    throw new Error(`Unknown preset: ${preset}`)
  }

  const { mhddosProxyConfig, distressConfig } = await getDefaultConfigs()
  if (overrides.distressConcurrency !== undefined) {
    distressConfig.concurrency = overrides.distressConcurrency
  }
  if (overrides.mhddosCopies !== undefined) {
    mhddosProxyConfig.copies = overrides.mhddosCopies
  }
  if (overrides.mhddosThreads !== undefined) {
    mhddosProxyConfig.threads = overrides.mhddosThreads
  }

  const moduleName = selectRandomModuleWithWeight()
  await installModule(moduleName, mhddosProxyConfig, distressConfig, callback)
  await window.executionEngineAPI.setModuleToRun(moduleName)
  await window.executionEngineAPI.startModule()
  await window.settingsAPI.system.setAutoUpdate(true)
  await window.settingsAPI.system.setStartOnBoot(true)
  await window.settingsAPI.system.setHideInTray(true)
}
