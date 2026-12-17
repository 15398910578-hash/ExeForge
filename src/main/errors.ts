// 错误映射:按"阶段判定 + 明确特征"分类,不做泛化的字符串猜测
import type { AppError, BuildStage, ErrorCode } from '@shared/types'

const NETWORK_SIGNATURES = [
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPROTO',
  'socket hang up',
  'getaddrinfo',
  'self-signed certificate',
  'certificate verify failed',
  'RequestError',
  'Connect Timeout',
  'connect ETIMEDOUT',
  'Cannot download',
  'Got status code 403',
  'Got status code 404',
  'status code 403',
  'status code 404',
  'Network request failed'
]

const NATIVE_SIGNATURES = [
  'gyp ERR!',
  'node-gyp',
  'error MSB',
  'MSBuild',
  'LINK : fatal error',
  'prebuild-install'
]

const BUILDER_MISSING_SIGNATURES = ['Cannot find module', "Cannot find module 'electron-builder'"]

// electron-builder 的硬性规则:electron 只能放在 devDependencies
const ELECTRON_DEPS_SIGNATURE = 'is only allowed in "devDependencies"'

export interface FailureInput {
  stage: BuildStage
  cancelled: boolean
  code: number | null
  spawnError: string | null
  tail: string
}

export function classifyFailure(f: FailureInput): AppError {
  if (f.cancelled) {
    return {
      code: 'cancelled',
      title: '打包已取消',
      hint: '进程树已结束(taskkill /T /F)。如需继续,请重新开始打包。'
    }
  }

  // c. build 脚本失败 → 按阶段判定,不做字符串匹配
  if (f.stage === 'build') {
    return {
      code: 'build-script',
      title: 'build 脚本执行失败',
      hint: '请先在项目里手动跑通 npm run build,再回来打包。',
      detail: tail(f.tail)
    }
  }

  // b. 原生模块编译失败(node-gyp)
  const native = NATIVE_SIGNATURES.find((s) => f.tail.includes(s))
  if (native) {
    return {
      code: 'native-module',
      title: '原生模块编译失败',
      hint: `检测到原生模块编译问题(${native})。建议安装 electron-rebuild 并执行 npx electron-rebuild,使原生模块匹配 Electron 的 ABI 版本。`,
      detail: tail(f.tail)
    }
  }

  // a. 网络超时 / 下载失败
  const network = NETWORK_SIGNATURES.find((s) => f.tail.includes(s))
  if (network) {
    return {
      code: 'network',
      title: '网络超时或下载失败',
      hint: `检测到网络类错误(${network})。建议在配置中开启"国内镜像加速"后重试。`,
      detail: tail(f.tail)
    }
  }

  // e. electron 放在了 dependencies(electron-builder 硬性规则)
  if (f.tail.includes(ELECTRON_DEPS_SIGNATURE)) {
    return {
      code: 'generic',
      title: 'electron 依赖位置不正确',
      hint: 'electron-builder 要求 electron 位于 devDependencies(而不是 dependencies)。请调整项目 package.json 后重试。',
      detail: tail(f.tail)
    }
  }

  // d. 缺 electron-builder / 进程启动失败
  const missing = BUILDER_MISSING_SIGNATURES.find((s) => f.tail.includes(s))
  if (f.spawnError === 'ENOENT' || missing) {
    return {
      code: 'builder-missing',
      title: '缺少 electron-builder',
      hint: '目标项目未安装 electron-builder。请在"环境检测"里使用一键安装。',
      detail: tail(f.tail)
    }
  }

  return {
    code: 'generic',
    title: `打包失败(退出码 ${f.code ?? '未知'})`,
    hint: '请查看日志详情定位问题。',
    detail: tail(f.tail)
  }
}

function tail(s: string): string {
  const cleaned = s.replace(/\r\n/g, '\n')
  return cleaned.length > 6000 ? '…' + cleaned.slice(-6000) : cleaned
}

export function cancelledError(): AppError {
  return { code: 'cancelled', title: '打包已取消', hint: '' }
}

export function precheckError(code: ErrorCode, title: string, hint: string): AppError {
  return { code, title, hint }
}
