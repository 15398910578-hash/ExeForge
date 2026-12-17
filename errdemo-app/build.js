// 故意失败的 build 脚本:验证"build 脚本失败 → 先手动跑通 npm run build"映射
console.log('simulating a failing build step...')
process.exit(1)
