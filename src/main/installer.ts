// 一键安装 electron-builder 到用户项目(devDependencies)
// 注意:这是需求 1 明确要求的操作(npm i -D electron-builder),
// 是"不修改用户项目文件"红线的唯一授权例外;npm 默认以 ^x.y.z 写入,即锁定主版本号。
import type { InstallResult, LogChunk } from '@shared/types'
import { killTree, resolveNpmCliJs, runSystemNodeScript, withMirrorEnv, type SpawnHandle } from './sysproc'

let active: SpawnHandle | null = null
let activeCancelled = false

export function cancelInstall(): boolean {
  if (!active) return false
  activeCancelled = true
  const pid = active.child.pid
  if (pid) killTree(pid)
  return true
}

export function currentInstallHandle(): SpawnHandle | null {
  return active
}

export function installBuilder(
  projectDir: string,
  useMirror: boolean,
  onChunk: (chunk: LogChunk) => void
): Promise<InstallResult> {
  const cli = resolveNpmCliJs()
  if (!cli) {
    onChunk({
      source: 'installer',
      stream: 'stderr',
      text: '未找到系统 npm,无法安装 electron-builder。请先安装 Node.js。\n'
    })
    return Promise.resolve({ code: null, cancelled: false })
  }
  activeCancelled = false
  onChunk({
    source: 'installer',
    stream: 'stdout',
    text: `> npm install --save-dev electron-builder${useMirror ? '(已启用国内镜像)' : ''}\n`
  })
  const handle = runSystemNodeScript(
    cli,
    ['install', '--save-dev', 'electron-builder', '--no-audit', '--no-fund'],
    {
      cwd: projectDir,
      env: withMirrorEnv(useMirror),
      onChunk: (stream, text) => onChunk({ source: 'installer', stream, text })
    }
  )
  active = handle
  return handle.done.then(({ code }) => {
    active = null
    return { code, cancelled: activeCancelled }
  })
}
