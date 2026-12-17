// ExeForge 验收驱动:经 CDP 驱动渲染层,执行与真人一致的 UI 操作路径
// 用法: node scripts/drive.mjs <command> [args]
// 命令:
//   import <dir>              通过"最近项目"下拉导入项目(触发 change 事件)
//   click <elementId>         点击指定 id 的元素
//   set <elementId> <value>   设置 input/select 的值并触发 change
//   state                     输出关键 UI 状态(JSON)
//   errors                    输出渲染进程错误
const PORT = 9222

async function connectPage(title = 'ExeForge') {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
  const page = pages.find((p) => p.type === 'page' && p.title === title) ?? pages.find((p) => p.type === 'page')
  if (!page) throw new Error('未找到 CDP 页面')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = () => reject(new Error('ws 连接失败'))
  })
  let id = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id)
      pending.delete(m.id)
      m.error ? reject(new Error(m.error.message)) : resolve(m.result)
    }
  }
  return {
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const mid = ++id
        pending.set(mid, { resolve, reject })
        ws.send(JSON.stringify({ id: mid, method, params }))
      })
    }
  }
}

async function evalJs(client, expression) {
  const r = await client.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  }
  return r.result?.value
}

const [, , cmd, ...args] = process.argv
const client = await connectPage()
await client.send('Runtime.enable')

switch (cmd) {
  case 'import': {
    const dir = args[0]
    const r = await evalJs(
      client,
      `(async () => {
        const sel = document.querySelector('#recent-projects')
        let opt = [...sel.options].find(o => o.value.toLowerCase() === ${JSON.stringify(dir)}.toLowerCase())
        if (!opt) {
          // 不在最近列表:走真实按钮路径需要系统对话框,这里直接调用与按钮一致的导入逻辑
          await window.exeforge.importProject(${JSON.stringify(dir)}).then(info => {
            // 通过 UI 相同的状态路径:模拟选中最近项目触发导入
            const sel2 = document.querySelector('#recent-projects')
            const o = document.createElement('option')
            o.value = info.dir
            o.textContent = info.name
            sel2.appendChild(o)
            opt = o
          })
        }
        sel.value = opt.value
        sel.dispatchEvent(new Event('change'))
        await new Promise(r => setTimeout(r, 2500))
        return JSON.stringify({
          projectPath: document.querySelector('#project-path').textContent,
          name: document.querySelector('#f-name').value,
          appid: document.querySelector('#f-appid').value,
          version: document.querySelector('#f-version').value,
          author: document.querySelector('#f-author').value,
          output: document.querySelector('#f-output').value,
          startDisabled: document.querySelector('#btn-start').disabled,
          chips: [...document.querySelectorAll('#env-chips .chip')].map(c => c.textContent)
        })
      })()`
    )
    console.log(r)
    break
  }
  case 'click': {
    const r = await evalJs(
      client,
      `(async () => {
        const el = document.getElementById(${JSON.stringify(args[0])})
        if (!el) return 'element not found: ' + ${JSON.stringify(args[0])}
        el.click()
        await new Promise(r => setTimeout(r, 700))
        return JSON.stringify({
          modalHidden: document.querySelector('#confirm-mask').classList.contains('hidden'),
          confirmPath: document.querySelector('#confirm-path').textContent,
          confirmItems: [...document.querySelectorAll('#confirm-list li')].map(li => li.textContent),
          errs: window.__errs ?? []
        })
      })()`
    )
    console.log(r)
    break
  }
  case 'set': {
    const [id, value] = args
    const r = await evalJs(
      client,
      `(async () => {
        const el = document.getElementById(${JSON.stringify(id)})
        if (!el) return 'element not found'
        if (el.type === 'checkbox') el.checked = ${JSON.stringify(value)} === 'true'
        else el.value = ${JSON.stringify(value)}
        el.dispatchEvent(new Event('change'))
        await new Promise(r => setTimeout(r, 300))
        return 'ok'
      })()`
    )
    console.log(r)
    break
  }
  case 'waitresult': {
    const timeoutMs = Number(args[0] ?? 120000)
    const r = await evalJs(
      client,
      `(async () => {
        const t0 = Date.now()
        while (Date.now() - t0 < ${timeoutMs}) {
          const panel = document.querySelector('#result-panel')
          if (!panel.classList.contains('hidden') && panel.textContent.trim()) {
            const h = panel.querySelector('h3')
            const hint = panel.querySelector('.err-hint')
            return JSON.stringify({
              title: h ? h.textContent : '',
              hint: hint ? hint.textContent : '',
              cancelHidden: document.querySelector('#btn-cancel').classList.contains('hidden')
            })
          }
          await new Promise(r => setTimeout(r, 500))
        }
        return JSON.stringify({ title: '(timeout)', hint: '', cancelHidden: document.querySelector('#btn-cancel').classList.contains('hidden') })
      })()`
    )
    console.log(r)
    break
  }
  case 'state': {
    const r = await evalJs(
      client,
      `(async () => {
        await new Promise(r => setTimeout(r, 300))
        const logEl = document.querySelector('#log')
        return JSON.stringify({
          stages: [...document.querySelectorAll('#stage-steps .stage-pill')].map(p => p.textContent + (p.classList.contains('active') ? '(进行中)' : p.classList.contains('done') ? '(完成)' : '')),
          logLines: logEl.childElementCount,
          logTail: [...logEl.children].slice(-14).map(d => d.textContent),
          resultHidden: document.querySelector('#result-panel').classList.contains('hidden'),
          resultText: document.querySelector('#result-panel').textContent.slice(0, 800),
          startDisabled: document.querySelector('#btn-start').disabled,
          cancelHidden: document.querySelector('#btn-cancel').classList.contains('hidden'),
          errs: window.__errs ?? []
        })
      })()`
    )
    console.log(r)
    break
  }
  case 'errors': {
    const r = await evalJs(client, `JSON.stringify(window.__errs ?? [])`)
    console.log(r)
    break
  }
  default:
    console.log('unknown command:', cmd)
}

process.exit(0)
