// ANSI 转义处理:
// 1) 行级:\r 进度条覆盖区分于 \n,CRLF 折叠为一次换行
// 2) 颜色:SGR 16 色映射为固定 class 名(白名单 Map,无动态类名拼接)
// 3) 全程不用 innerHTML / 标记字符串拼接,输出 (text, classes) 片段,渲染走 textContent
export type LineKind = 'complete' | 'open'

export interface LineEvent {
  stream: 'stdout' | 'stderr'
  kind: LineKind
  text: string
}

/** 按流缓冲原始输出,产出"完成行 / 开放行(进度条)"事件 */
export class LogStream {
  private states: Record<'stdout' | 'stderr', StreamState> = {
    stdout: { current: '' },
    stderr: { current: '' }
  }

  feed(stream: 'stdout' | 'stderr', text: string): LineEvent[] {
    const events: LineEvent[] = []
    const state = this.states[stream]
    let pendingCR = false
    for (const ch of text) {
      if (pendingCR) {
        if (ch === '\n') {
          events.push({ stream, kind: 'complete', text: state.current })
          state.current = ''
          pendingCR = false
          continue
        }
        // 孤立 \r:进度条覆盖,清空当前行重新累计
        state.current = ''
        pendingCR = false
      }
      if (ch === '\r') {
        pendingCR = true
        continue
      }
      if (ch === '\n') {
        events.push({ stream, kind: 'complete', text: state.current })
        state.current = ''
        continue
      }
      state.current += ch
    }
    if (pendingCR) {
      events.push({ stream, kind: 'open', text: '' })
    }
    return events
  }
}

interface StreamState {
  current: string
}

/** SGR 颜色码 → 白名单 class(固定映射) */
const SGR_CLASSES: ReadonlyMap<string, string> = new Map([
  ['30', 'c-black'],
  ['31', 'c-red'],
  ['32', 'c-green'],
  ['33', 'c-yellow'],
  ['34', 'c-blue'],
  ['35', 'c-magenta'],
  ['36', 'c-cyan'],
  ['37', 'c-white'],
  ['90', 'c-gray'],
  ['91', 'c-red-b'],
  ['92', 'c-green-b'],
  ['93', 'c-yellow-b'],
  ['94', 'c-blue-b'],
  ['95', 'c-magenta-b'],
  ['96', 'c-cyan-b'],
  ['97', 'c-white-b']
])

export interface AnsiSegment {
  text: string
  classes: string[]
}

const isDigitish = (c: string): boolean => c === ';' || c === '?' || (c >= '0' && c <= '9')
const isFinalByte = (c: string): boolean => (c >= '@' && c <= '~' && c !== 'm') || c === 'm'

/**
 * 把一行文本拆为带 class 的片段(SGR 16 色 + 加粗)。
 * 手写扫描器:无正则 exec、无标记字符串拼接。
 */
export function ansiSegments(text: string): AnsiSegment[] {
  const segments: AnsiSegment[] = []
  let classes: string[] = []
  let plain = ''
  let i = 0
  const flush = (): void => {
    if (plain) {
      segments.push({ text: plain, classes: [...classes] })
      plain = ''
    }
  }

  while (i < text.length) {
    const c0 = text[i]
    if (c0 === '' && text[i + 1] === '[') {
      // CSI 序列:参数字节(0-9 ; ?)… 终止字节(@-~)
      let j = i + 2
      while (j < text.length && isDigitish(text[j])) j++
      if (j < text.length && isFinalByte(text[j])) {
        flush()
        const params = text.slice(i + 2, j)
        const final = text[j]
        i = j + 1
        if (final === 'm') {
          const codes = params === '' ? ['0'] : params.split(';')
          for (const code of codes) {
            if (code === '0' || code === '39' || code === '') {
              classes = []
            } else {
              const cls = SGR_CLASSES.get(code)
              if (cls && !classes.includes(cls)) classes.push(cls)
            }
          }
        }
        continue
      }
    }
    plain += c0
    i++
  }
  flush()
  return segments
}
