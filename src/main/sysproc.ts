// 系统 Node.js 定位与子进程封装
//
// 安全设计(防命令注入):
// - 本文件内所有 spawn / spawnSync 的可执行文件一律是"字面量"系统工具名
//   ('where.exe' / 'node.exe' / 'taskkill.exe'),可执行文件名不来自任何外部输入;
//   PATH 解析交给 Windows CreateProcess 的标准查找。
// - 传给 node.exe 的 .js 入口(npm-cli.js / electron-builder 的 cli)全部由本模块
//   内部解析得到,经 existsSync + 扩展名校验,不接收渲染层传入的路径。
// - 其余参数逐个过 sanitizeArg(禁止 \r \n \0),防止参数伪造/截断。
// - shell 显式 false,全程无 shell 命令字符串拼接(中文/空格路径无需转义)。
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

let cachedNode: string | null | undefined
let cachedNpmCli: string | null | undefined

/** 在 PATH 上定位系统 node.exe(参数为字面量) */
export function findSystemNode(): string | null {
  if (cachedNode !== undefined) return cachedNode
  const res = spawnSync('where.exe', ['node'], { windowsHide: true, timeout: 10_000 })
  cachedNode = res.status === 0 ? firstPath(res.stdout) : null
  return cachedNode
}

/** 由系统 node 的位置推导 npm-cli.js */
export function resolveNpmCliJs(): string | null {
  if (cachedNpmCli !== undefined) return cachedNpmCli
  const node = findSystemNode()
  let found = node ? join(dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js') : null
  if (!found || !existsSync(found)) {
    found = null
    const res = spawnSync('where.exe', ['npm'], { windowsHide: true, timeout: 10_000 })
    if (res.status === 0) {
      for (const line of res.stdout.toString().split(/\r?\n/)) {
        const p = join(dirname(line.trim()), 'node_modules', 'npm', 'bin', 'npm-cli.js')
        if (existsSync(p)) {
          found = p
          break
        }
      }
    }
  }
  cachedNpmCli = found && existsSync(found) ? found : null
  return cachedNpmCli
}

/** 解析用户项目内 electron-builder 的 CLI 入口(node + cli.js 方式调用) */
export function resolveBuilderCliJs(projectDir: string): string | null {
  const pkgPath = join(projectDir, 'node_modules', 'electron-builder', 'package.json')
  try {
    if (!existsSync(pkgPath)) return null
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { bin?: Record<string, string> }
    const rel = pkg.bin?.['electron-builder'] ?? pkg.bin?.['electron-builder.cmd'] ?? 'cli.js'
    const p = join(projectDir, 'node_modules', 'electron-builder', rel)
    return p.endsWith('.js') && existsSync(p) ? p : null
  } catch {
    return null
  }
}

export function clearPathCache(): void {
  cachedNode = undefined
  cachedNpmCli = undefined
}

function firstPath(stdout: Buffer): string | null {
  for (const line of stdout.toString().split(/\r?\n/)) {
    const p = line.trim()
    if (p) return p
  }
  return null
}

/** 参数净化:禁止控制字符,防止伪造参数或截断命令行 */
function sanitizeArg(arg: string): string {
  if (/[\r\n\0]/.test(arg)) {
    throw new Error('参数包含非法控制字符,已拒绝执行')
  }
  return arg
}

function assertJsEntry(entryJs: string): void {
  if (!entryJs.toLowerCase().endsWith('.js') || !existsSync(entryJs)) {
    throw new Error(`拒绝执行:.js 入口不存在或扩展名非法(${entryJs})`)
  }
}

export interface SpawnRunOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  onChunk?: (stream: 'stdout' | 'stderr', text: string) => void
}

export interface SpawnHandle {
  child: ChildProcess
  done: Promise<{ code: number | null; spawnError: string | null }>
}

/**
 * 用系统 node.exe 执行一个 .js CLI(如 npm-cli.js / electron-builder cli.js)。
 * 可执行文件为字面量 'node.exe';入口 js 与参数分别经存在性与控制字符校验。
 */
export function runSystemNodeScript(entryJs: string, args: string[], opts: SpawnRunOptions = {}): SpawnHandle {
  assertJsEntry(entryJs)
  const safeArgs = [entryJs, ...args.map(sanitizeArg)]
  const child = spawn('node.exe', safeArgs, {
    cwd: opts.cwd,
    env: opts.env,
    windowsHide: true,
    shell: false
  })
  const done = new Promise<{ code: number | null; spawnError: string | null }>((resolve) => {
    child.stdout?.setEncoding('utf-8')
    child.stderr?.setEncoding('utf-8')
    child.stdout?.on('data', (d: string) => opts.onChunk?.('stdout', d))
    child.stderr?.on('data', (d: string) => opts.onChunk?.('stderr', d))
    child.on('error', (err) => {
      opts.onChunk?.('stderr', `无法启动进程 node.exe(${err.message})\n`)
      resolve({ code: null, spawnError: (err as NodeJS.ErrnoException).code ?? err.message })
    })
    child.on('close', (code) => resolve({ code, spawnError: null }))
  })
  return { child, done }
}

/** 结束整棵进程树(字面量 'taskkill.exe',/T 连同子进程、/F 强制) */
export function killTree(pid: number): void {
  if (!Number.isInteger(pid) || pid <= 0) return
  spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
    windowsHide: true,
    shell: false
  })
}

/** 注入国内镜像环境变量 */
export function withMirrorEnv(useMirror: boolean): NodeJS.ProcessEnv {
  if (!useMirror) return { ...process.env }
  return {
    ...process.env,
    ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
    ELECTRON_BUILDER_BINARIES_MIRROR: 'https://npmmirror.com/mirrors/electron-builder-binaries/'
  }
}
