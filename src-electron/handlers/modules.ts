import { Distress, Config as DistressConfig } from 'app/lib/module/distress'
import { MHDDOSProxy, Config as MHDDOSProxyConfig } from 'app/lib/module/mhddosproxy'
import { ModuleName, Module } from 'app/lib/module/module'
import { IpcMainInvokeEvent, ipcMain } from 'electron'

function requireModule (modules: Array<Distress | MHDDOSProxy>, moduleName: ModuleName): Distress | MHDDOSProxy {
  const module = modules.find((candidate) => candidate.name === moduleName)
  if (!module) {
    throw new Error(`Module ${moduleName} not found`)
  }
  return module
}

export function handleModules (modules: Array<Distress | MHDDOSProxy>) {
  ipcMain.handle('modules:getAllVersions', async (_e, moduleName: ModuleName) => {
    return await requireModule(modules, moduleName).getAllVersions()
  })

  ipcMain.handle('modules:installVersion', async (_e, moduleName: ModuleName, versionTag: string) => {
    const module = requireModule(modules, moduleName)

    for await (const progress of module.installVersion(versionTag)) {
      if (_e.sender.isDestroyed()) {
        return
      }
      try {
        _e.sender.send('modules:installProgress', moduleName, versionTag, progress)
      } catch (error) {
        console.warn('[modules] Failed to send install progress', error)
        return
      }
    }
  })

  ipcMain.handle('modules:uninstallVersion', async (_e, moduleName: ModuleName, versionTag: string) => {
    await requireModule(modules, moduleName).uninstallVersion(versionTag)
  })

  ipcMain.handle('modules:getConfig', async (_e: IpcMainInvokeEvent, moduleName: ModuleName) => {
    return await requireModule(modules, moduleName).getConfig()
  })

  ipcMain.handle('modules:setConfig', async (_e, moduleName: ModuleName, config: DistressConfig | MHDDOSProxyConfig) => {
    await (requireModule(modules, moduleName) as Module<typeof config>).setConfig(config)
  })

  ipcMain.handle('modules:refreshVersions', async (_e, moduleName: ModuleName) => {
    const module = requireModule(modules, moduleName)
    module.clearGithubReleaseCache()
    return await module.getAllVersions()
  })
}
