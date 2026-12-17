// 最小主进程(缺 electron-builder 测试用)
const { app, BrowserWindow } = require('electron')

app.whenReady().then(() => {
  new BrowserWindow({ width: 400, height: 300 }).loadURL('data:text/html,<h1>builderdemo</h1>')
})
app.on('window-all-closed', () => app.quit())
