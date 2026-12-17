// 模拟原生模块编译失败:输出 node-gyp 真实错误特征
console.log('gyp ERR! configure error')
console.log('gyp ERR! stack Error: Could not find any Python installation to use')
process.exit(1)
