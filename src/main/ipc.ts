// IPC 注册:主进程全部能力的唯一入口
import { BrowserWindow, dialog, ipcMain, shell, app } from 'electron'
import { readFileSync } from 'node:fs'
import type { BuildOptions, FormPersist, IconPickResult, LogChunk, StageInfo } from '@shared/types'
import { checkEnv } from './envcheck'
import { cancelInstall, installBuilder } from './installer'
import { validateIconPng } from './pngsize'
import { readProjectInfo } from './project'
import { cancelBuild, isRunning, startBuild } from './runner'
import { getPersisted, recordProject, saveForm, setOutputDir } from './store'

export function registerIpc(win: BrowserWindow): void {
  const send = (channel: string, payload: unknown) => {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }

  ipcMain.handle('project:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择 Electron 项目目录',
      properties: ['openDirectory']
    })
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
  })

  ipcMain.handle('project:import', (_e, dir: string) => {
    if (typeof dir !== 'string' || dir.length === 0) throw new Error('目录为空')
    const info = readProjectInfo(dir)
    recordProject(info.dir, info.name)
    return info
  })

  ipcMain.handle('env:check', () => checkEnv())

  ipcMain.handle('installer:run', async (_e, args: { projectDir: string; useMirror: boolean }) => {
    const onChunk = (chunk: LogChunk) => send('log', chunk)
    return installBuilder(args.projectDir, Boolean(args.useMirror), onChunk)
  })

  ipcMain.handle('installer:cancel', () => cancelInstall())

  ipcMain.handle('dialog:pickOutput', async (_e, defaultPath?: string) => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择输出目录',
      defaultPath: defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory']
    })
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
  })

  ipcMain.handle('dialog:pickIcon', async (): Promise<IconPickResult> => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择应用图标(256×256 以上的 PNG)',
      filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      properties: ['openFile']
    })
    if (r.canceled || r.filePaths.length === 0) throw new Error('__cancelled__')
    const path = r.filePaths[0]
    const buf = readFileSync(path)
    const size = validateIconPng(buf)
    return { path, width: size.width, height: size.height }
  })

  // 恢复持久化的图标:重新校验文件仍有效
  ipcMain.handle('icon:validate', (_e, p: string): IconPickResult => {
    const buf = readFileSync(p)
    const size = validateIconPng(buf)
    return { path: p, width: size.width, height: size.height }
  })

  ipcMain.handle('build:start', async (_e, opts: BuildOptions) => {
    if (isRunning()) {
      return {
        ok: false,
        products: [],
        error: { code: 'generic', title: '已有打包任务在执行', hint: '请等待当前任务结束或先取消。' }
      }
    }
    const onLog = (chunk: LogChunk) => send('log', chunk)
    const onStage = (info: StageInfo) => send('build:stage', info)
    return startBuild(opts, { onLog, onStage })
  })

  ipcMain.handle('build:cancel', () => cancelBuild())

  ipcMain.handle('shell:openPath', (_e, p: string) => {
    if (typeof p === 'string' && p.length > 0) void shell.openPath(p)
    return true
  })

  ipcMain.handle('store:get', () => getPersisted())
  ipcMain.handle('store:saveForm', (_e, form: Partial<FormPersist>) => saveForm(form))
  ipcMain.handle(
    'store:setOutputDir',
    (_e, args: { projectDir: string; outputDir: string }) => setOutputDir(args.projectDir, args.outputDir)
  )
  // project:import 里已记录最近项目,这里不再重复暴露

  ipcMain.handle('app:versions', () => ({
    app: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node
  }))
}
