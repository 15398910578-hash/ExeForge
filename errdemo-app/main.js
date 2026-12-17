// 最小主进程(与 demo 相同),用于错误映射测试
const { app, BrowserWindow } = require('electron')

app.whenReady().then(() => {
  new BrowserWindow({ width: 400, height: 300, title: 'errdemo' }).loadURL('data:text/html,<h1>errdemo</h1>')
})
app.on('window-all-closed', () => app.quit())
