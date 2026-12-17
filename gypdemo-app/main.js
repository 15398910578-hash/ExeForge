// 通用最小主进程(错误映射测试用,不会真正运行)
const { app, BrowserWindow } = require('electron')

app.whenReady().then(() => {
  new BrowserWindow({ width: 400, height: 300 }).loadURL('data:text/html,<h1>fixture</h1>')
})
app.on('window-all-closed', () => app.quit())
