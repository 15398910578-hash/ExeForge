// 主进程 / 渲染进程共享类型

/** 产物类型:both=完整版+便携版(默认) installer=仅完整版 portable=仅便携版 */
export type ArtifactType = 'both' | 'installer' | 'portable'

/** 打包阶段 */
export type BuildStage = 'install' | 'build' | 'package'

export interface ProjectInfo {
  dir: string
  name: string
  version: string
  author: string
  description: string
  main: string
  scripts: Record<string, string>
  dependencies: Record<string, string>
  devDependencies: Record<string, string>
  /** package.json 中声明的 electron 版本范围(dependencies ∪ devDependencies) */
  electronRange: string | null
  /** node_modules/electron/package.json 的实际版本 */
  electronInstalled: string | null
  /** dependencies 或 devDependencies 任一处含 electron */
  hasElectronDep: boolean
  hasBuildScript: boolean
  /** electron-builder 声明的版本范围 */
  builderRange: string | null
  /** node_modules/electron-builder 的实际版本 */
  builderInstalled: string | null
  hasBuilderDep: boolean
}

export interface EnvReport {
  nodeVersion: string | null
  npmVersion: string | null
  problems: string[]
}

export interface BuildOptions {
  projectDir: string
  outputDir: string
  iconPath: string | null
  artifactType: ArtifactType
  runInstall: boolean
  runBuild: boolean
  useMirror: boolean
  appId: string
  productName: string
  version: string
  author: string
}

export interface ProductInfo {
  fileName: string
  sizeBytes: number
  fullPath: string
}

export type ErrorCode =
  | 'network'
  | 'native-module'
  | 'build-script'
  | 'builder-missing'
  | 'cancelled'
  | 'generic'

export interface AppError {
  code: ErrorCode
  title: string
  hint: string
  /** 日志尾部原文,供展开排查 */
  detail?: string
}

export interface StageInfo {
  stage: BuildStage
  label: string
  index: number
  total: number
}

export interface LogChunk {
  source: 'build' | 'installer'
  stream: 'stdout' | 'stderr'
  text: string
}

export interface BuildOutcome {
  ok: boolean
  cancelled?: boolean
  code?: number | null
  products: ProductInfo[]
  error?: AppError
}

export interface IconPickResult {
  path: string
  width: number
  height: number
}

export interface FormPersist {
  artifactType: ArtifactType
  runInstall: boolean
  runBuild: boolean
  useMirror: boolean
  iconPath: string | null
}

export interface PersistData {
  recentProjects: { dir: string; name: string; lastUsed: number }[]
  outputDirs: Record<string, string>
  form: FormPersist
}

export interface InstallResult {
  code: number | null
  cancelled: boolean
}
