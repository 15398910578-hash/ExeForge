// ExeForge 主进程入口
import { app, BrowserWindow, Menu } from 'electron'
import { join } from 'node:path'
import { registerIpc } from './ipc'
import { cancelBuild, isRunning } from './runner'
import { cancelInstall } from './installer'

let win: BrowserWindow | null = null

function createWindow(): void {
  win = new BrowserWindow({
    width: 1180,
    height: 840,
    minWidth: 980,
    minHeight: 660,
    title: 'ExeForge',
    backgroundColor: '#16181d',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  win.on('closed', () => {
    win = null
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    createWindow()
    if (win) registerIpc(win)
  })
}

app.on('window-all-closed', () => {
  app.quit()
})

// 关窗/退出时确保结束打包与安装的进程树,不留孤儿进程
app.on('before-quit', () => {
  if (isRunning()) cancelBuild()
  cancelInstall()
})
