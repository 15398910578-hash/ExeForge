// 解析用户项目的 package.json 并做 Electron 项目校验
// 红线:只读,绝不修改用户项目的任何文件
import { basename } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProjectInfo } from '@shared/types'

interface PkgJson {
  name?: string
  version?: string
  author?: string | { name?: string }
  description?: string
  main?: string
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

function readInstalledVersion(projectDir: string, pkgName: string): string | null {
  try {
    const p = join(projectDir, 'node_modules', pkgName, 'package.json')
    if (!existsSync(p)) return null
    const pkg = JSON.parse(readFileSync(p, 'utf-8')) as { version?: string }
    return pkg.version ?? null
  } catch {
    return null
  }
}

function authorText(author: PkgJson['author']): string {
  if (!author) return ''
  return typeof author === 'string' ? author : (author.name ?? '')
}

export function readProjectInfo(projectDir: string): ProjectInfo {
  const pkgPath = join(projectDir, 'package.json')
  if (!existsSync(pkgPath)) {
    throw new Error('所选目录中没有 package.json,请确认这是一个 Node.js / Electron 项目根目录')
  }
  let pkg: PkgJson
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as PkgJson
  } catch (e) {
    throw new Error(`package.json 解析失败:${e instanceof Error ? e.message : String(e)}`)
  }

  const deps = pkg.dependencies ?? {}
  const devDeps = pkg.devDependencies ?? {}
  const electronRange = deps['electron'] ?? devDeps['electron'] ?? null
  const builderRange = devDeps['electron-builder'] ?? deps['electron-builder'] ?? null

  return {
    dir: projectDir,
    name: pkg.name || basename(projectDir),
    version: pkg.version || '1.0.0',
    author: authorText(pkg.author),
    description: pkg.description ?? '',
    main: pkg.main ?? '',
    scripts: pkg.scripts ?? {},
    dependencies: deps,
    devDependencies: devDeps,
    electronRange,
    electronInstalled: electronRange ? readInstalledVersion(projectDir, 'electron') : null,
    hasElectronDep: Boolean(electronRange),
    hasBuildScript: Boolean(pkg.scripts?.['build']),
    builderRange,
    builderInstalled: builderRange ? readInstalledVersion(projectDir, 'electron-builder') : null,
    hasBuilderDep: Boolean(builderRange)
  }
}

/** 生成默认 appId:com.exeforge.<净化后的项目名> */
export function defaultAppId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
  const safe = slug && /^[a-z]/.test(slug) ? slug : `app-${slug || 'project'}`
  return `com.exeforge.${safe}`
}
