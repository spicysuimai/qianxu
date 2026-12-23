import { start } from '../server/index.mjs'
import { resolve } from 'node:path'
const port = Number(process.env.PORT || 4318)
await start({
  port,
  enableTrial: process.env.QX_OFFLINE !== '1',
  trustDir: process.env.QX_OFFLINE === '1' ? null : process.env.QX_TRUST_DIR,
  host: '127.0.0.1',
  staticDir: resolve('dist/build/h5'),
  dataDir: resolve(process.env.QX_HOME || '.local/demo'),
})
console.log('签序本机演示 http://127.0.0.1:' + port)
