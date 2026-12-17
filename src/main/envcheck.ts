// 环境检测:系统 Node.js / npm 版本
import { spawnSync } from 'node:child_process'
import type { EnvReport } from '@shared/types'
import { findSystemNode, resolveNpmCliJs } from './sysproc'

export function checkEnv(): EnvReport {
  const problems: string[] = []
  let nodeVersion: string | null = null
  let npmVersion: string | null = null

  const node = findSystemNode()
  if (!node) {
    problems.push('未检测到系统 Node.js,请先安装 Node.js(建议 18+)并确保 node 在 PATH 上')
  } else {
    const r = spawnSync('node.exe', ['-v'], { windowsHide: true, timeout: 10_000 })
    nodeVersion = r.status === 0 ? r.stdout.toString().trim() : null
    if (!nodeVersion) problems.push('node.exe 无法执行,请检查 Node.js 安装')

    const npmCli = resolveNpmCliJs()
    if (!npmCli) {
      problems.push('未找到 npm(安装可能不完整),无法执行 npm install / 一键安装 electron-builder')
    } else {
      const r2 = spawnSync('node.exe', [npmCli, '-v'], { windowsHide: true, timeout: 20_000 })
      npmVersion = r2.status === 0 ? r2.stdout.toString().trim() : null
      if (!npmVersion) problems.push('npm 无法执行,请检查 Node.js / npm 安装')
    }
  }

  return { nodeVersion, npmVersion, problems }
}
