// 持久化:userData/config.json
// 记录最近项目、每个项目的上次输出目录、上次的表单配置(含产物类型)
import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ArtifactType, FormPersist } from '@shared/types'

const MAX_RECENT = 8

export interface PersistShape {
  recentProjects: { dir: string; name: string; lastUsed: number }[]
  outputDirs: Record<string, string>
  form: FormPersist
}

export const DEFAULT_FORM: FormPersist = {
  artifactType: 'both',
  runInstall: true,
  runBuild: true,
  useMirror: true,
  iconPath: null
}

let cache: PersistShape | null = null

function file(): string {
  return join(app.getPath('userData'), 'config.json')
}

function load(): PersistShape {
  if (cache) return cache
  let loaded: Partial<PersistShape> = {}
  try {
    if (existsSync(file())) loaded = JSON.parse(readFileSync(file(), 'utf-8'))
  } catch {
    loaded = {}
  }
  cache = {
    recentProjects: Array.isArray(loaded.recentProjects) ? loaded.recentProjects : [],
    outputDirs: loaded.outputDirs && typeof loaded.outputDirs === 'object' ? loaded.outputDirs : {},
    form: { ...DEFAULT_FORM, ...(loaded.form ?? {}) }
  }
  // 兜底:保证产物类型永远合法(下拉框始终有选中项)
  const valid: ArtifactType[] = ['both', 'installer', 'portable']
  if (!valid.includes(cache.form.artifactType)) cache.form.artifactType = 'both'
  return cache
}

function save(): void {
  if (!cache) return
  try {
    mkdirSync(app.getPath('userData'), { recursive: true })
    writeFileSync(file(), JSON.stringify(cache, null, 2), 'utf-8')
  } catch {
    // 持久化失败不阻断功能
  }
}

export function getPersisted(): PersistShape {
  return structuredClone(load())
}

export function recordProject(dir: string, name: string): void {
  const data = load()
  data.recentProjects = data.recentProjects.filter((p) => p.dir.toLowerCase() !== dir.toLowerCase())
  data.recentProjects.unshift({ dir, name, lastUsed: Date.now() })
  data.recentProjects = data.recentProjects.slice(0, MAX_RECENT)
  save()
}

export function setOutputDir(projectDir: string, outputDir: string): void {
  const data = load()
  data.outputDirs[projectDir.toLowerCase()] = outputDir
  save()
}

export function getOutputDir(projectDir: string): string | null {
  return load().outputDirs[projectDir.toLowerCase()] ?? null
}

export function saveForm(form: Partial<FormPersist>): void {
  const data = load()
  data.form = { ...data.form, ...form }
  const valid: ArtifactType[] = ['both', 'installer', 'portable']
  if (!valid.includes(data.form.artifactType)) data.form.artifactType = 'both'
  save()
}
