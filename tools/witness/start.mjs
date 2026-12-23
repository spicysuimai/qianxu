#!/usr/bin/env node
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { startWitness } from './service.mjs'
import { pathToFileURL } from 'node:url'

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2)
  const open = args.includes('--open')
  const env = args.includes('--live') ? 'live' : 'demo'
  const paths = args.filter((x) => !['--open', '--live'].includes(x))
  if (paths.length > 1 || paths[0]?.startsWith('-'))
    throw Error('用法：node tools/witness/start.mjs [保管目录] [--open] [--live]')
  const dir = paths[0] ? resolve(paths[0]) : join(homedir(), '.qianxu', 'witness', env)
  const app = await startWitness({ dir, env })
  console.log('签序 · 独立见证台\n保管目录 ' + dir)
  console.log('仅在这台设备上打开，勿分享以下临时链接\n' + app.url)
  if (open && process.platform === 'win32') {
    const p = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', app.url], {
      windowsHide: true,
      stdio: 'ignore',
    })
    p.on('error', () => console.log('请在本机浏览器手动打开上面的链接。'))
    p.unref()
  }
  const finish = async () => {
    await app.close()
    process.exitCode = 0
  }
  process.once('SIGINT', finish)
  process.once('SIGTERM', finish)
}
