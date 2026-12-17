// 最小 WebSocket 客户端(RFC6455)+ CDP 页面连接,仅用于本工具的自动化验收驱动
import http from 'node:http'
import crypto from 'node:crypto'

export async function listPages(port = 9222) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: '/json' }, (res) => {
        let d = ''
        res.on('data', (c) => (d += c))
        res.on('end', () => {
          try {
            resolve(JSON.parse(d))
          } catch (e) {
            reject(e)
          }
        })
      })
      .on('error', reject)
  })
}

class MiniWebSocket {
  constructor(socket) {
    this.socket = socket
    this.buffer = Buffer.alloc(0)
    this.listeners = new Map()
    socket.on('data', (chunk) => this._onData(chunk))
    socket.on('error', () => this._emit('close', null))
    socket.on('close', () => this._emit('close', null))
  }

  static connect(url) {
    const { hostname, port, path } = new URL(url)
    const key = crypto.randomBytes(16).toString('base64')
    return new Promise((resolve, reject) => {
      const req = http.request({
        hostname,
        port,
        path,
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Key': key,
          'Sec-WebSocket-Version': '13'
        }
      })
      req.on('upgrade', (res, socket) => {
        const digest = crypto
          .createHash('sha1')
          .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64')
        if (res.headers['sec-websocket-accept'] !== digest) {
          reject(new Error('websocket 握手校验失败'))
          socket.destroy()
          return
        }
        resolve(new MiniWebSocket(socket))
      })
      req.on('error', reject)
      req.end()
    })
  }

  _emit(ev, payload) {
    this.listeners.get(ev)?.forEach((fn) => fn(payload))
  }

  on(ev, fn) {
    if (!this.listeners.has(ev)) this.listeners.set(ev, [])
    this.listeners.get(ev).push(fn)
    return this
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (true) {
      const frame = this._tryParse()
      if (!frame) break
      if (frame.opcode === 0x8) {
        this.close()
        this._emit('close', null)
        return
      }
      if (frame.opcode === 0x9) {
        this._sendRaw(0xa, frame.payload) // pong
        continue
      }
      if (frame.opcode === 0x1) this._emit('message', frame.payload.toString('utf-8'))
    }
  }

  _tryParse() {
    const buf = this.buffer
    if (buf.length < 2) return null
    const fin = (buf[0] & 0x80) !== 0
    const opcode = buf[0] & 0x0f
    const masked = (buf[1] & 0x80) !== 0
    let len = buf[1] & 0x7f
    let offset = 2
    if (len === 126) {
      if (buf.length < 4) return null
      len = buf.readUInt16BE(2)
      offset = 4
    } else if (len === 127) {
      if (buf.length < 10) return null
      len = Number(buf.readBigUInt64BE(2))
      offset = 10
    }
    const maskLen = masked ? 4 : 0
    if (buf.length < offset + maskLen + len) return null
    let payload = buf.subarray(offset + maskLen, offset + maskLen + len)
    if (masked) {
      const mask = buf.subarray(offset, offset + 4)
      const unmasked = Buffer.from(payload)
      for (let i = 0; i < unmasked.length; i++) unmasked[i] ^= mask[i % 4]
      payload = unmasked
    }
    this.buffer = buf.subarray(offset + maskLen + len)
    if (!fin) return { opcode: 0x0, payload } // 分片帧在本场景按完整消息近似处理
    return { opcode, payload }
  }

  send(text) {
    this._sendRaw(0x1, Buffer.from(text, 'utf-8'))
  }

  _sendRaw(opcode, payload) {
    const mask = crypto.randomBytes(4)
    const masked = Buffer.from(payload)
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4]
    let header
    if (payload.length < 126) {
      header = Buffer.from([0x80 | opcode, 0x80 | payload.length])
    } else if (payload.length < 65536) {
      header = Buffer.alloc(4)
      header[0] = 0x80 | opcode
      header[1] = 0x80 | 126
      header.writeUInt16BE(payload.length, 2)
    } else {
      header = Buffer.alloc(10)
      header[0] = 0x80 | opcode
      header[1] = 0x80 | 127
      header.writeBigUInt64BE(BigInt(payload.length), 2)
    }
    this.socket.write(Buffer.concat([header, mask, masked]))
  }

  close() {
    try {
      this.socket.destroy()
    } catch {
      // 已关闭
    }
  }
}

export async function connectPage(port = 9222, title = 'ExeForge') {
  const pages = await listPages(port)
  const page = pages.find((p) => p.type === 'page' && p.title === title) ?? pages.find((p) => p.type === 'page')
  if (!page) throw new Error('未找到 CDP 页面')
  const ws = await MiniWebSocket.connect(page.webSocketDebuggerUrl)
  const client = {
    ws,
    msgId: 0,
    pending: new Map(),
    events: [],
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++client.msgId
        client.pending.set(id, { resolve, reject })
        ws.send(JSON.stringify({ id, method, params }))
      })
    }
  }
  ws.on('message', (data) => {
    const m = JSON.parse(data)
    if (m.id && client.pending.has(m.id)) {
      const { resolve, reject } = client.pending.get(m.id)
      client.pending.delete(m.id)
      if (m.error) reject(new Error(m.error.message))
      else resolve(m.result)
      return
    }
    if (m.method) client.events.push(m)
  })
  return client
}

export async function evalJs(client, expression) {
  const r = await client.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  }
  return r.result?.value
}
