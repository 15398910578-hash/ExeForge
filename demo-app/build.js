// 演示用 build 脚本:生成 dist/build-info.json,验证"自动执行 build 脚本"阶段
const { mkdirSync, writeFileSync } = require('node:fs')
const pkg = require('./package.json')

mkdirSync('dist', { recursive: true })
writeFileSync(
  'dist/build-info.json',
  JSON.stringify({ version: pkg.version, builtAt: new Date().toISOString() }, null, 2)
)
console.log('build done: dist/build-info.json')
