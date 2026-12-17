// 预加载:以 contextBridge 暴露类型化 API,渲染进程不直接接触 Node/Electron
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { BuildOptions, FormPersist, IconPickResult, LogChunk, PersistData, ProjectInfo, StageInfo } from '../shared/types'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const handler = (_e: IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const api = {
  pickProjectDir: (): Promise<string | null> => ipcRenderer.invoke('project:pick'),
  importProject: (dir: string): Promise<ProjectInfo> => ipcRenderer.invoke('project:import', dir),
  checkEnv: () => ipcRenderer.invoke('env:check'),
  installBuilder: (projectDir: string, useMirror: boolean) =>
    ipcRenderer.invoke('installer:run', { projectDir, useMirror }),
  cancelInstall: (): Promise<boolean> => ipcRenderer.invoke('installer:cancel'),
  pickOutputDir: (defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:pickOutput', defaultPath),
  pickIcon: (): Promise<IconPickResult> => ipcRenderer.invoke('dialog:pickIcon'),
  validateIcon: (path: string): Promise<IconPickResult> => ipcRenderer.invoke('icon:validate', path),
  openPath: (p: string): Promise<void> => ipcRenderer.invoke('shell:openPath', p),
  getPersisted: (): Promise<PersistData> => ipcRenderer.invoke('store:get'),
  saveForm: (form: Partial<FormPersist>): Promise<void> => ipcRenderer.invoke('store:saveForm', form),
  setOutputDir: (projectDir: string, outputDir: string): Promise<void> =>
    ipcRenderer.invoke('store:setOutputDir', { projectDir, outputDir }),
  startBuild: (opts: BuildOptions) => ipcRenderer.invoke('build:start', opts),
  cancelBuild: (): Promise<boolean> => ipcRenderer.invoke('build:cancel'),
  versions: () => ipcRenderer.invoke('app:versions'),
  onLog: (cb: (chunk: LogChunk) => void) => subscribe<LogChunk>('log', cb),
  onStage: (cb: (info: StageInfo) => void) => subscribe<StageInfo>('build:stage', cb)
}

export type ExeForgeApi = typeof api

contextBridge.exposeInMainWorld('exeforge', api)
