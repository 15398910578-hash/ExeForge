import type { ExeForgeApi } from '../../preload/index'

declare global {
  interface Window {
    exeforge: ExeForgeApi
  }
}

export {}
