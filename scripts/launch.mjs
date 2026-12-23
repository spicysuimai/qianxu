import { spawn } from 'node:child_process'

const port = Number(process.env.PORT || 4318)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('服务端口无效')
const url = 'http://127.0.0.1:' + port + '/'
async function ready() {
  try {
    const r = await fetch(url + 'api/health', { signal: AbortSignal.timeout(1200), redirect: 'error' })
    const info = await r.json()
    return r.ok && info.ok && info.demo && info.version === '0.2.0'
  } catch {
    return false
  }
}

if (!(await ready())) {
  process.env.PORT = String(port)
  await import('./serve.mjs')
}
console.log('打开签序 · ' + url)
if (process.platform === 'win32') {
  const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
    stdio: 'ignore',
    windowsHide: true,
  })
  child.on('error', () => console.log('请用浏览器打开 ' + url))
  child.unref()
}
