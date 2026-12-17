// 模拟网络超时:输出与 @electron/get / npm 一致的网络错误特征
console.log('RequestError: connect ETIMEDOUT 93.184.216.34:443')
console.log('npm error code ETIMEDOUT')
console.log('npm error network request to https://registry.example.com/foo failed')
process.exit(1)
