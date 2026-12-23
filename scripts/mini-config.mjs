import { readFileSync, writeFileSync, existsSync } from 'node:fs'
const config = 'dist/build/mp-weixin/project.config.json'
const json = JSON.parse(readFileSync(config, 'utf8'))
const local = '.local/test-appid'
const id = process.env.QX_TEST_APPID || (existsSync(local) ? readFileSync(local, 'utf8').trim() : '')
if (id) {
  if (!/^wx[a-f0-9]{16}$/.test(id)) throw Error('测试号格式无效')
  json.appid = id
  writeFileSync(config, JSON.stringify(json, null, 2), 'utf8')
  console.log('仅本机构建产物使用测试号')
}
