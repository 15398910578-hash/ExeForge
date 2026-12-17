// 打包执行器:阶段进程链 + 实时日志 + 取消(taskkill /T /F)
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type {
  AppError,
  BuildOptions,
  BuildOutcome,
  BuildStage,
  LogChunk,
  ProductInfo,
  StageInfo
} from '@shared/types'
import { cancelledError, classifyFailure } from './errors'
import { readProjectInfo } from './project'
import {
  findSystemNode,
  killTree,
  resolveBuilderCliJs,
  resolveNpmCliJs,
  runSystemNodeScript,
  withMirrorEnv,
  type SpawnHandle
} from './sysproc'
import { expectedArtifacts, generateYml } from './ymlgen'

export interface RunnerListeners {
  onLog(chunk: LogChunk): void
  onStage(info: StageInfo): void
}

interface ActiveRun {
  handle: SpawnHandle
  cancelled: boolean
}

let active: ActiveRun | null = null

export function isRunning(): boolean {
  return active !== null
}

export function cancelBuild(): boolean {
  if (!active) return false
  active.cancelled = true
  const pid = active.handle.child.pid
  if (pid) killTree(pid)
  return true
}

interface StageDef {
  stage: BuildStage
  label: string
  run: () => SpawnHandle
}

export async function startBuild(o: BuildOptions, listeners: RunnerListeners): Promise<BuildOutcome> {
  // 滚动日志尾部:供错误分类做特征匹配(网络/gyp 等)
  let tailBuffer = ''
  const appendTail = (text: string) => {
    tailBuffer += text
    if (tailBuffer.length > 20_000) tailBuffer = tailBuffer.slice(-10_000)
  }
  const log = (stream: 'stdout' | 'stderr', text: string) => {
    appendTail(text)
    listeners.onLog({ source: 'build', stream, text })
  }

  // ---- 前置检查 ----
  const problems: AppError[] = []
  if (!findSystemNode()) {
    problems.push({ code: 'generic', title: '未检测到系统 Node.js', hint: '请先安装 Node.js(建议 18+)。' })
  }
  const npmCli = resolveNpmCliJs()
  if (!npmCli) {
    problems.push({ code: 'generic', title: '未找到系统 npm', hint: 'Node.js 安装可能不完整。' })
  }
  const builderCli = resolveBuilderCliJs(o.projectDir)
  if (!builderCli) {
    problems.push({
      code: 'builder-missing',
      title: '缺少 electron-builder',
      hint: '目标项目未安装 electron-builder,请先使用"一键安装"。'
    })
  }
  if (problems.length > 0) {
    log('stderr', problems.map((p) => `✖ ${p.title}:${p.hint}`).join('\n') + '\n')
    return { ok: false, products: [], error: problems[0] }
  }

  // yml 先行生成(输出目录必经步骤,由 UI 确认后才会走到这里)
  let ymlPath: string
  try {
    ymlPath = generateYml(o).ymlPath
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    log('stderr', `✖ electron-builder.yml 写入失败:${msg}\n`)
    return {
      ok: false,
      products: [],
      error: { code: 'generic', title: 'electron-builder.yml 写入失败', hint: '请检查输出目录是否可写。', detail: msg }
    }
  }
  log('stdout', `配置已写入:${ymlPath}\n`)

  // ---- 组装阶段(可选 npm install → 可选 build → electron-builder --win) ----
  const stages: StageDef[] = []
  if (o.runInstall) {
    stages.push({
      stage: 'install',
      label: '安装依赖 (npm install)',
      run: () =>
        runSystemNodeScript(npmCli!, ['install', '--no-audit', '--no-fund'], {
          cwd: o.projectDir,
          env: withMirrorEnv(o.useMirror),
          onChunk: (stream, text) => log(stream, text)
        })
    })
  }
  if (o.runBuild) {
    // 防呆:项目没有 build 脚本时跳过并提示
    let hasBuild = false
    try {
      hasBuild = Boolean(readProjectInfo(o.projectDir).scripts['build'])
    } catch {
      hasBuild = false
    }
    if (hasBuild) {
      stages.push({
        stage: 'build',
        label: '构建产物 (npm run build)',
        run: () =>
          runSystemNodeScript(npmCli!, ['run', 'build'], {
            cwd: o.projectDir,
            env: withMirrorEnv(o.useMirror),
            onChunk: (stream, text) => log(stream, text)
          })
      })
    } else {
      log('stdout', '(项目没有 build 脚本,跳过构建阶段)\n')
    }
  }
  stages.push({
    stage: 'package',
    label: 'electron-builder 打包 (--win)',
    run: () =>
      runSystemNodeScript(builderCli!, ['--config', ymlPath, '--win'], {
        cwd: o.projectDir,
        env: withMirrorEnv(o.useMirror),
        onChunk: (stream, text) => log(stream, text)
      })
  })

  // ---- 依次执行 ----
  for (let i = 0; i < stages.length; i++) {
    const def = stages[i]
    listeners.onStage({ stage: def.stage, label: def.label, index: i + 1, total: stages.length })
    log('stdout', `\n───── [${i + 1}/${stages.length}] ${def.label} ─────\n`)

    const handle = def.run()
    active = { handle, cancelled: false }
    const { code, spawnError } = await handle.done
    const cancelled = active.cancelled
    active = null

    if (spawnError) {
      appendTail(`\n[spawn error] ${spawnError}\n`)
    }
    if (code === 0) continue
    if (cancelled) {
      log('stdout', '\n(已取消,进程树已终止)\n')
      return { ok: false, cancelled: true, products: [], error: cancelledError() }
    }
    log('stderr', `\n✖ 阶段失败:${def.label}(退出码 ${code ?? '未知'})\n`)
    const error = classifyFailure({
      stage: def.stage,
      cancelled: false,
      code,
      spawnError,
      tail: tailBuffer
    })
    return { ok: false, products: [], code, error }
  }

  // ---- 收集产物 ----
  const products = scanProducts(o)
  for (const p of products) {
    log('stdout', `✔ ${p.fileName}(${formatSize(p.sizeBytes)}) → ${p.fullPath}\n`)
  }
  if (products.length === 0) {
    log('stderr', '⚠ 打包命令成功,但输出目录中没有找到 .exe 产物,请检查 electron-builder 日志。\n')
  }
  listeners.onStage({ stage: 'package', label: '完成', index: stages.length, total: stages.length })
  return { ok: true, code: 0, products }
}

/** 产物扫描:优先匹配预期文件名,否则回退到输出目录下全部顶层 .exe */
function scanProducts(o: BuildOptions): ProductInfo[] {
  const expected = expectedArtifacts(o)
  const out: ProductInfo[] = []
  const seen = new Set<string>()
  const push = (fileName: string) => {
    const fullPath = join(o.outputDir, fileName)
    try {
      const st = statSync(fullPath)
      if (!st.isFile() || seen.has(fullPath.toLowerCase())) return
      seen.add(fullPath.toLowerCase())
      out.push({ fileName, sizeBytes: st.size, fullPath })
    } catch {
      // 文件不存在,跳过
    }
  }
  for (const e of expected) push(e.fileName)
  if (out.length === 0) {
    try {
      for (const name of readdirSync(o.outputDir)) {
        if (name.toLowerCase().endsWith('.exe') && !name.includes('unins')) push(name)
      }
    } catch {
      // 目录读取失败
    }
  }
  return out
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  return `${(bytes / 1024).toFixed(1)} KB`
}
