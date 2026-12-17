// 为错误映射测试夹具创建 electron-builder 的目录 junction(无需管理员权限)
const { mkdirSync, symlinkSync, existsSync } = require('node:fs')
const { join } = require('node:path')

const root = join(__dirname, '..')
const target = join(root, 'node_modules', 'electron-builder')

for (const dir of ['errdemo-app', 'gypdemo-app', 'netdemo-app']) {
  const nm = join(root, dir, 'node_modules')
  mkdirSync(nm, { recursive: true })
  const link = join(nm, 'electron-builder')
  if (existsSync(link)) {
    console.log('exists:', link)
    continue
  }
  symlinkSync(target, link, 'junction')
  console.log('created junction:', link)
}
