// electron-builder.yml 生成:写到输出目录,经 --config 传入,绝不写入用户项目
import { mkdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { stringify } from 'yaml'
import type { BuildOptions } from '@shared/types'

// files 最佳实践:全量包含 + 排除测试/文档/IDE 配置等非运行时内容。
// 注意:不排除 src/** 等源码目录,因为无法假定用户项目的运行时入口位置
// (main 字段可能指向任意目录),宁可多打包也不损坏产物。
const FILES_PATTERNS = [
  '**/*',
  '!**/{.git,.github,.vscode,.idea,.husky,.nyc_output,.cache,coverage,docs,doc,examples,example,temp,tmp,tests,test,__tests__,spec}/**',
  '!**/*.{md,markdown,log,map}'
]

/** 输出目录在项目内时,将其排除,避免把上一次的产物打进 asar */
function filesPatterns(o: BuildOptions): string[] {
  const patterns = [...FILES_PATTERNS]
  const rel = relative(o.projectDir, o.outputDir)
  if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
    patterns.push(`!${rel.replace(/\\/g, '/')}/**`)
  }
  return patterns
}

export interface YmlResult {
  ymlPath: string
  content: string
}

export function generateYml(o: BuildOptions): YmlResult {
  const wantInstaller = o.artifactType !== 'portable'
  const wantPortable = o.artifactType !== 'installer'

  const win: Record<string, unknown> = { target: buildTargets(o) }
  if (o.iconPath) win['icon'] = o.iconPath

  const cfg: Record<string, unknown> = {
    appId: o.appId,
    productName: o.productName,
    directories: { output: o.outputDir },
    asar: true,
    files: filesPatterns(o),
    win
  }
  if (wantInstaller) {
    cfg['nsis'] = {
      oneClick: false,
      perMachine: false,
      // 允许用户选择安装路径
      allowToChangeInstallationDirectory: true,
      // 桌面 + 开始菜单快捷方式
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      // 中文安装界面
      installerLanguages: ['zh_CN'],
      language: '2052',
      artifactName: '${productName}-${version}-Setup.${ext}'
    }
  }
  if (wantPortable) {
    cfg['portable'] = {
      artifactName: '${productName}-${version}-portable.${ext}'
    }
  }

  const content = stringify(cfg, { lineWidth: 0 })
  mkdirSync(o.outputDir, { recursive: true })
  const ymlPath = join(o.outputDir, 'electron-builder.yml')
  writeFileSync(ymlPath, content, 'utf-8')
  return { ymlPath, content }
}

function buildTargets(o: BuildOptions): { target: string; arch: string[] }[] {
  const targets: { target: string; arch: string[] }[] = []
  if (o.artifactType !== 'portable') targets.push({ target: 'nsis', arch: ['x64'] })
  if (o.artifactType !== 'installer') targets.push({ target: 'portable', arch: ['x64'] })
  return targets
}

/** 确认对话框与结果扫描用的预期产物文件名 */
export function expectedArtifacts(o: BuildOptions): { fileName: string; kind: string }[] {
  const res: { fileName: string; kind: string }[] = []
  if (o.artifactType !== 'portable') {
    res.push({ fileName: `${o.productName}-${o.version}-Setup.exe`, kind: '完整版安装包(NSIS)' })
  }
  if (o.artifactType !== 'installer') {
    res.push({ fileName: `${o.productName}-${o.version}-portable.exe`, kind: '便携版(portable)' })
  }
  return res
}
