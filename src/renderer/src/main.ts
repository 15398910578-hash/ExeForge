// 渲染进程 UI 逻辑(原生 DOM,无框架)
import './style.css'
import { LogStream, ansiSegments, type LineEvent } from './ansi'
import type {
  ArtifactType,
  BuildOptions,
  BuildOutcome,
  EnvReport,
  IconPickResult,
  PersistData,
  ProductInfo,
  ProjectInfo,
  StageInfo
} from '../../shared/types'

// ---------- 小工具 ----------
function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error(`缺少元素 #${id}`)
  return el as T
}

function toast(msg: string, ms = 3200): void {
  const t = $('toast')
  t.textContent = msg
  t.classList.remove('hidden')
  window.setTimeout(() => t.classList.add('hidden'), ms)
}

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 ** 2).toFixed(2)} MB`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function slugAppId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `com.exeforge.${slug && /^[a-z]/.test(slug) ? slug : `app-${slug || 'project'}`}`
}

// ---------- 状态 ----------
interface AppState {
  project: ProjectInfo | null
  outputDir: string
  icon: IconPickResult | null
  overrideWarning: boolean
  running: boolean
}

const state: AppState = {
  project: null,
  outputDir: '',
  icon: null,
  overrideWarning: false,
  running: false
}

const logStream = new LogStream()
const logEl = $<HTMLDivElement>('log')

// ---------- 日志渲染 ----------
let autoScroll = true
logEl.addEventListener('scroll', () => {
  autoScroll = logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 48
})

// 每个流最多保留一个"开放行"(进度条覆盖)
const openLines: Record<'stdout' | 'stderr', HTMLDivElement | null> = { stdout: null, stderr: null }

function renderLine(ev: LineEvent): void {
  const existing = openLines[ev.stream]
  if (ev.kind === 'open') {
    if (existing) {
      existing.textContent = ''
      fillSegments(existing, '')
    }
    return
  }
  if (existing) openLines[ev.stream] = null
  const div = document.createElement('div')
  div.className = `log-line ${ev.stream}`
  fillSegments(div, ev.text)
  if (existing) {
    // 有未闭合的进度行:把它定格为完成行
    logEl.replaceChild(div, existing)
  } else {
    logEl.appendChild(div)
  }
}

function fillSegments(div: HTMLDivElement, text: string): void {
  for (const seg of ansiSegments(text)) {
    const span = document.createElement('span')
    span.textContent = seg.text
    if (seg.classes.length > 0) span.className = seg.classes.join(' ')
    div.appendChild(span)
  }
  if (div.childNodes.length === 0) div.textContent = ''
}

function appendLogChunk(stream: 'stdout' | 'stderr', text: string): void {
  const limit = 3000 // 行数上限,防止内存膨胀
  for (const ev of logStream.feed(stream, text)) {
    if (ev.kind === 'complete' && ev.text === '' && openLines[ev.stream]) {
      // \r 后紧跟 \n 的空完成行:仅闭合开放行
      openLines[ev.stream] = null
      continue
    }
    renderLine(ev)
  }
  while (logEl.childElementCount > limit) logEl.removeChild(logEl.firstElementChild as ChildNode)
  if (autoScroll) logEl.scrollTop = logEl.scrollHeight
}

function clearLog(): void {
  logEl.textContent = ''
  openLines.stdout = null
  openLines.stderr = null
}

// ---------- 阶段指示 ----------
function renderStages(info: StageInfo | null): void {
  const box = $('stage-steps')
  if (!info) {
    box.textContent = ''
    const hint = document.createElement('span')
    hint.className = 'hint'
    hint.textContent = '等待开始…'
    box.appendChild(hint)
    return
  }
  box.textContent = ''
  for (let i = 0; i < info.total; i++) {
    const pill = document.createElement('span')
    pill.className = 'stage-pill'
    const no = document.createElement('span')
    no.textContent = String(i + 1)
    pill.appendChild(no)
    if (i < info.index - 1) {
      pill.classList.add('done')
      no.textContent = '✓'
    } else if (i === info.index - 1) {
      pill.classList.add('active')
    }
    pill.appendChild(document.createTextNode(i === info.index - 1 ? info.label : stageNameByIndex(i)))
    box.appendChild(pill)
  }
}

function stageNameByIndex(i: number): string {
  // 非当前阶段只知道序号,展示通用名
  const names = ['npm install', 'npm run build', 'electron-builder --win']
  return names[Math.min(i, names.length - 1)]
}

// ---------- 表单 ----------
function formValues(): Required<Pick<BuildOptions, 'artifactType' | 'runInstall' | 'runBuild' | 'useMirror'>> & {
  productName: string
  appId: string
  version: string
  author: string
} {
  return {
    artifactType: $<HTMLSelectElement>('f-type').value as ArtifactType,
    runInstall: $<HTMLInputElement>('f-install').checked,
    runBuild: $<HTMLInputElement>('f-build').checked,
    useMirror: $<HTMLInputElement>('f-mirror').checked,
    productName: $<HTMLInputElement>('f-name').value.trim(),
    appId: $<HTMLInputElement>('f-appid').value.trim(),
    version: $<HTMLInputElement>('f-version').value.trim(),
    author: $<HTMLInputElement>('f-author').value.trim()
  }
}

function persistForm(): void {
  const v = formValues()
  void window.exeforge.saveForm({
    artifactType: v.artifactType,
    runInstall: v.runInstall,
    runBuild: v.runBuild,
    useMirror: v.useMirror,
    iconPath: state.icon?.path ?? null
  })
}

function bindFormEvents(): void {
  for (const id of ['f-type', 'f-install', 'f-build', 'f-mirror']) {
    $(id).addEventListener('change', persistForm)
  }
  for (const id of ['f-name', 'f-appid', 'f-version', 'f-author']) {
    $(id).addEventListener('change', persistForm)
  }
}

// ---------- 校验与按钮状态 ----------
function updateStartButton(): void {
  const btn = $<HTMLButtonElement>('btn-start')
  const ready =
    state.project !== null &&
    state.outputDir !== '' &&
    !state.running &&
    (state.project.hasElectronDep || state.overrideWarning)
  btn.disabled = !ready
  btn.title = !state.project
    ? '请先选择项目目录'
    : state.outputDir === ''
      ? '请先选择输出目录(保存位置为必填项)'
      : state.running
        ? '正在打包中'
        : !state.project.hasElectronDep && !state.overrideWarning
          ? '未检测到 electron 依赖,请确认后选择"仍然继续"'
          : '开始打包'
}

// ---------- 项目导入 ----------
async function importProject(dir: string): Promise<void> {
  setProjectUiLoading(true)
  try {
    const info = await window.exeforge.importProject(dir)
    state.project = info
    state.overrideWarning = false
    state.outputDir = ''
    $('project-path').textContent = info.dir
    $('warn-banner').classList.add('hidden')

    // 预填表单
    $<HTMLInputElement>('f-name').value = info.name
    $<HTMLInputElement>('f-version').value = info.version
    $<HTMLInputElement>('f-author').value = info.author
    $<HTMLInputElement>('f-appid').value = slugAppId(info.name)

    // 环境检测(node / npm / electron / electron-builder)
    const [env] = await Promise.all([window.exeforge.checkEnv()])
    renderEnv(env, info)

    // 无 electron 依赖:警告而非终止
    if (!info.hasElectronDep) {
      $('warn-text').textContent = `未检测到 electron 依赖(dependencies / devDependencies 均无),这可能不是 Electron 项目。`
      $('warn-banner').classList.remove('hidden')
    }

    // 输出目录:优先用上次的,否则默认 <项目>\release
    const saved = await window.exeforge.getPersisted()
    const remembered = saved.outputDirs[dir.toLowerCase()]
    setOutputDir(remembered || joinPath(info.dir, 'release'))

    // build 开关:仅在有 build 脚本时可用;切换项目时按持久化偏好恢复勾选
    const buildToggle = $<HTMLInputElement>('f-build')
    buildToggle.disabled = !info.hasBuildScript
    if (!info.hasBuildScript) buildToggle.checked = false
    else buildToggle.checked = saved.form.runBuild

    refreshRecentSelect(dir)
    void window.exeforge
      .getPersisted()
      .then((p) => {
        const found = p.recentProjects.find((r) => r.dir.toLowerCase() === dir.toLowerCase())
        if (!found) return
      })
      .catch(() => {})
  } catch (e) {
    state.project = null
    $('project-path').textContent = '(导入失败)'
    toast(e instanceof Error ? e.message : String(e))
  } finally {
    setProjectUiLoading(false)
    updateStartButton()
  }
}

function setProjectUiLoading(loading: boolean): void {
  $<HTMLButtonElement>('btn-pick-project').disabled = loading
  $<HTMLSelectElement>('recent-projects').disabled = loading
}

function renderEnv(env: EnvReport, info: ProjectInfo): void {
  const chips = $('env-chips')
  chips.textContent = ''
  const add = (text: string, cls?: string): void => {
    const chip = document.createElement('span')
    chip.className = `chip${cls ? ` ${cls}` : ''}`
    chip.textContent = text
    chips.appendChild(chip)
  }
  add(env.nodeVersion ? `Node ${env.nodeVersion}` : 'Node 未检测到', env.nodeVersion ? 'ok' : 'bad')
  add(env.npmVersion ? `npm ${env.npmVersion}` : 'npm 未检测到', env.npmVersion ? 'ok' : 'bad')
  if (info.hasElectronDep) {
    const v = info.electronInstalled ?? info.electronRange ?? '?'
    add(`Electron ${v}`, 'ok')
  }
  if (info.hasBuilderDep) {
    add(info.builderInstalled ? `electron-builder ${info.builderInstalled}` : 'electron-builder 未安装', info.builderInstalled ? 'ok' : 'bad')
    $<HTMLButtonElement>('btn-install-builder').classList.add('hidden')
  } else {
    add('electron-builder 未安装', 'bad')
    $<HTMLButtonElement>('btn-install-builder').classList.remove('hidden')
  }
  for (const p of env.problems) add(p, 'bad')
}

function refreshRecentSelect(currentDir?: string): void {
  void window.exeforge.getPersisted().then((data) => {
    const sel = $<HTMLSelectElement>('recent-projects')
    sel.textContent = ''
    const placeholder = document.createElement('option')
    placeholder.value = ''
    placeholder.textContent = '最近项目…'
    sel.appendChild(placeholder)
    for (const r of data.recentProjects) {
      const opt = document.createElement('option')
      opt.value = r.dir
      opt.textContent = `${r.name} — ${r.dir}`
      if (currentDir && r.dir.toLowerCase() === currentDir.toLowerCase()) opt.selected = true
      sel.appendChild(opt)
    }
  }).catch(() => {})
}

// ---------- 输出目录 ----------
function setOutputDir(dir: string): void {
  state.outputDir = dir
  $<HTMLInputElement>('f-output').value = dir
  updateStartButton()
}

async function browseOutput(): Promise<void> {
  if (!state.project) {
    toast('请先选择项目目录')
    return
  }
  const dir = await window.exeforge.pickOutputDir(state.outputDir || joinPath(state.project.dir, 'release'))
  if (dir) setOutputDir(dir)
}

// ---------- 预期产物(确认弹窗) ----------
function expectedFileNames(productName: string, version: string, type: ArtifactType): { fileName: string; kind: string }[] {
  const res: { fileName: string; kind: string }[] = []
  if (type !== 'portable') res.push({ fileName: `${productName}-${version}-Setup.exe`, kind: '完整版安装包' })
  if (type !== 'installer') res.push({ fileName: `${productName}-${version}-portable.exe`, kind: '便携版' })
  return res
}

function openConfirm(): void {
  const v = formValues()
  $<HTMLSpanElement>('confirm-path').textContent = state.outputDir
  const list = $('confirm-list')
  list.textContent = ''
  for (const item of expectedFileNames(v.productName || state.project?.name || 'app', v.version || '1.0.0', v.artifactType)) {
    const li = document.createElement('li')
    const name = document.createElement('span')
    name.textContent = item.fileName
    const kind = document.createElement('span')
    kind.className = 'kind'
    kind.textContent = item.kind
    li.appendChild(name)
    li.appendChild(kind)
    list.appendChild(li)
  }
  $('confirm-mask').classList.remove('hidden')
}

function closeConfirm(): void {
  $('confirm-mask').classList.add('hidden')
}

// ---------- 打包执行 ----------
async function beginBuild(): Promise<void> {
  closeConfirm()
  const v = formValues()
  if (!state.project || !state.outputDir) return

  const opts: BuildOptions = {
    projectDir: state.project.dir,
    outputDir: state.outputDir,
    iconPath: state.icon?.path ?? null,
    artifactType: v.artifactType,
    runInstall: v.runInstall,
    runBuild: v.runBuild,
    useMirror: v.useMirror,
    appId: v.appId,
    productName: v.productName || state.project.name,
    version: v.version || state.project.version,
    author: v.author
  }

  state.running = true
  $('result-panel').classList.add('hidden')
  clearLog()
  renderStages(null)
  $<HTMLButtonElement>('btn-start').disabled = true
  $<HTMLButtonElement>('btn-cancel').classList.remove('hidden')
  $<HTMLButtonElement>('btn-pick-project').disabled = true
  $<HTMLButtonElement>('btn-pick-output').disabled = true
  $<HTMLButtonElement>('btn-install-builder').disabled = true

  void window.exeforge.saveForm({
    artifactType: v.artifactType,
    runInstall: v.runInstall,
    runBuild: v.runBuild,
    useMirror: v.useMirror,
    iconPath: state.icon?.path ?? null
  })
  void window.exeforge.setOutputDir(state.project.dir, state.outputDir)

  try {
    const outcome = await window.exeforge.startBuild(opts)
    finishBuild(outcome)
  } catch (e) {
    finishBuild({
      ok: false,
      products: [],
      error: {
        code: 'generic',
        title: '打包流程异常终止',
        hint: e instanceof Error ? e.message : String(e)
      }
    })
  } finally {
    state.running = false
    $<HTMLButtonElement>('btn-cancel').classList.add('hidden')
    $<HTMLButtonElement>('btn-start').disabled = false
    $<HTMLButtonElement>('btn-pick-project').disabled = false
    $<HTMLButtonElement>('btn-pick-output').disabled = false
    $<HTMLButtonElement>('btn-install-builder').disabled = false
    updateStartButton()
  }
}

function finishBuild(outcome: BuildOutcome): void {
  const panel = $('result-panel')
  panel.classList.remove('hidden')
  panel.textContent = ''

  if (outcome.ok) {
    const h = document.createElement('h3')
    h.className = 'ok'
    h.textContent = '✔ 打包成功'
    panel.appendChild(h)
    const list = document.createElement('div')
    list.className = 'result-products'
    for (const p of outcome.products) {
      list.appendChild(productRow(p))
    }
    panel.appendChild(list)
    const actions = document.createElement('div')
    actions.className = 'result-actions'
    const btn = document.createElement('button')
    btn.className = 'ghost'
    btn.textContent = '📁 打开文件夹'
    btn.addEventListener('click', () => void window.exeforge.openPath(state.outputDir))
    actions.appendChild(btn)
    panel.appendChild(actions)
    panel.scrollIntoView({ block: 'nearest' })
  } else {
    const err = outcome.error
    const wrap = document.createElement('div')
    wrap.className = 'result-error'
    const h = document.createElement('h3')
    h.className = 'bad'
    h.textContent = `✖ ${err?.title ?? '打包失败'}${outcome.cancelled ? '(已取消)' : ''}`
    wrap.appendChild(h)
    const hint = document.createElement('p')
    hint.className = 'err-hint'
    hint.textContent = err?.hint ?? ''
    wrap.appendChild(hint)
    if (err?.detail) {
      const det = document.createElement('details')
      const sum = document.createElement('summary')
      sum.textContent = '查看日志尾部'
      det.appendChild(sum)
      const pre = document.createElement('pre')
      pre.textContent = err.detail
      det.appendChild(pre)
      wrap.appendChild(det)
    }
    panel.appendChild(wrap)
    if (!outcome.cancelled) panel.scrollIntoView({ block: 'nearest' })
  }
}

function productRow(p: ProductInfo): HTMLDivElement {
  const row = document.createElement('div')
  row.className = 'product'
  const icon = document.createElement('span')
  icon.className = 'p-icon'
  icon.textContent = p.fileName.includes('portable') ? '🧳' : '📦'
  const main = document.createElement('div')
  main.className = 'p-main'
  const name = document.createElement('div')
  name.className = 'p-name'
  name.textContent = p.fileName
  const path = document.createElement('div')
  path.className = 'p-path'
  path.textContent = p.fullPath
  main.appendChild(name)
  main.appendChild(path)
  const size = document.createElement('span')
  size.className = 'p-size'
  size.textContent = fmtSize(p.sizeBytes)
  row.appendChild(icon)
  row.appendChild(main)
  row.appendChild(size)
  return row
}

// ---------- 事件绑定 ----------
function bindEvents(): void {
  $<HTMLButtonElement>('btn-pick-project').addEventListener('click', async () => {
    const dir = await window.exeforge.pickProjectDir()
    if (dir) void importProject(dir)
  })

  $<HTMLSelectElement>('recent-projects').addEventListener('change', (e) => {
    const dir = (e.target as HTMLSelectElement).value
    if (dir) void importProject(dir)
  })

  $('btn-continue-anyway').addEventListener('click', () => {
    state.overrideWarning = true
    $('warn-banner').classList.add('hidden')
    updateStartButton()
    toast('已选择继续,打包结果可能不可用')
  })

  $<HTMLButtonElement>('btn-install-builder').addEventListener('click', async () => {
    if (!state.project) return
    const btn = $<HTMLButtonElement>('btn-install-builder')
    btn.disabled = true
    btn.textContent = '正在安装 electron-builder…'
    try {
      const v = formValues()
      const res = await window.exeforge.installBuilder(state.project.dir, v.useMirror)
      if (res.cancelled) toast('安装已取消')
      else if (res.code === 0) toast('electron-builder 安装成功')
      else toast('electron-builder 安装失败,请查看日志')
    } finally {
      btn.disabled = false
      btn.textContent = '⚙ 一键安装 electron-builder(npm i -D)'
      if (state.project) void importProject(state.project.dir)
    }
  })

  $<HTMLButtonElement>('btn-pick-icon').addEventListener('click', async () => {
    try {
      const icon = await window.exeforge.pickIcon()
      state.icon = icon
      $('icon-info').textContent = `${icon.path}( ${icon.width}×${icon.height} )`
      $('icon-info').classList.remove('hint')
      persistForm()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!msg.includes('__cancelled__')) toast(msg)
    }
  })

  $<HTMLButtonElement>('btn-pick-output').addEventListener('click', () => void browseOutput())
  $<HTMLButtonElement>('btn-start').addEventListener('click', () => {
    if (!state.project || !state.outputDir) return
    openConfirm()
  })

  $('btn-change-location').addEventListener('click', () => {
    closeConfirm()
    void browseOutput()
  })

  $('btn-confirm-start').addEventListener('click', () => void beginBuild())

  $('confirm-mask').addEventListener('click', (e) => {
    if (e.target === $('confirm-mask')) closeConfirm()
  })

  $<HTMLButtonElement>('btn-cancel').addEventListener('click', async () => {
    await window.exeforge.cancelBuild()
    toast('正在结束进程树…')
  })

  $<HTMLButtonElement>('btn-clear-log').addEventListener('click', clearLog)

  window.exeforge.onLog((chunk) => appendLogChunk(chunk.stream, chunk.text))
  window.exeforge.onStage((info) => renderStages(info))
}

// ---------- 初始化 ----------
function joinPath(a: string, b: string): string {
  // 仅用于展示/默认值的轻量拼接;真实路径操作在主进程
  return /[\\/]$/.test(a) ? a + b : a + '\\' + b
}

async function init(): Promise<void> {
  bindFormEvents()
  bindEvents()
  renderStages(null)

  try {
    const persisted: PersistData = await window.exeforge.getPersisted()
    $<HTMLInputElement>('f-install').checked = persisted.form.runInstall
    $<HTMLInputElement>('f-build').checked = persisted.form.runBuild
    $<HTMLInputElement>('f-mirror').checked = persisted.form.useMirror
    $<HTMLSelectElement>('f-type').value = persisted.form.artifactType
    if (persisted.form.iconPath) {
      // 恢复图标:重新校验文件,失效则清除显示
      try {
        const icon = await window.exeforge.validateIcon(persisted.form.iconPath)
        state.icon = icon
        $('icon-info').textContent = `${icon.path}( ${icon.width}×${icon.height} )`
        $('icon-info').classList.remove('hint')
      } catch {
        state.icon = null
        $('icon-info').textContent = '未设置(可选,需 256×256 以上 PNG)'
        $('icon-info').classList.add('hint')
        void window.exeforge.saveForm({ iconPath: null })
      }
    }
    refreshRecentSelect()
  } catch {
    // 持久化读取失败不阻断
  }

  try {
    const v = await window.exeforge.versions()
    $('app-versions').textContent = `ExeForge v${v.app} · Electron ${v.electron}`
  } catch {
    $('app-versions').textContent = ''
  }

  updateStartButton()
}

void init()
