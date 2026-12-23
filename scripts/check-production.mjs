/** Read-only deployment preflight. Do not print identifiers, account or cloud secrets. */
import {
  readSpace,
  validDcloud,
  validWx,
  validApplication,
  bindingMarker,
  cloudReady,
} from './product-config.mjs'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const env = process.env
const get = (name) => {
  try {
    return JSON.parse(readFileSync(name, 'utf8'))
  } catch {
    return null
  }
}
function link() {
  try {
    return !!readSpace(env)
  } catch {
    return false
  }
}
const directories = ['uni_modules', 'src/uni_modules']
const modules = ['uni-id-common', 'uni-id-co', 'uni-config-center']
const test = (v) => (v ? '已提供' : '待配置')
const found = modules.filter((name) =>
  directories.some((d) =>
    existsSync(
      resolve(d, name, 'uniCloud/cloudfunctions', name === 'uni-id-co' ? '' : 'common', name, 'package.json')
    )
  )
)
const referenced = ['qx-campus', 'qx-daily'].every((name) => {
  const base = 'uniCloud-aliyun/cloudfunctions/' + name
  const dep = get(base + '/package.json')?.dependencies?.['uni-id-common'] || ''
  return dep.startsWith('file:') && existsSync(resolve(base, dep.slice(5), 'package.json'))
})
const wx = validWx(env)
const dc = validDcloud(env)
const print = (name, ok) => console.log(name + '　' + test(ok))
print('微信小程序 AppID', wx)
print('DCloud AppID', dc)
print('阿里云空间客户端配置', link())
for (const m of modules) print('本地 ' + m, found.includes(m))
print('两组云对象的 uni-id-common 引用可解析', referenced)
const { daily, campus, timers } = cloudReady()
const stages = daily && campus && timers
console.log('日常抽签四张表与索引　' + (daily ? '齐备' : '需修复'))
console.log('独立见证六张表与索引　' + (campus ? '齐备' : '需修复'))
console.log('两组云对象与每分钟任务配置　' + (timers ? '齐备' : '需修复'))
const marker = 'dist/campus/linked/.qx-binding.sha256'
const delivered = get('dist/campus/linked/mp-weixin/project.config.json')
const ready =
  wx &&
  dc &&
  link() &&
  validApplication(env) &&
  existsSync(marker) &&
  readFileSync(marker, 'utf8').trim() === bindingMarker(env) &&
  delivered?.appid === env.QX_CAMPUS_APPID &&
  delivered?.setting?.urlCheck === true &&
  delivered.setting.es6 === false &&
  delivered.setting.minified === false
print('匹配当前配置的微信构建', ready)
console.log('此命令未访问线上、未上传数据。云对象、登录和实际定时执行需在目标空间另验。')
if (process.argv.includes('--strict') && (!ready || !stages || !referenced || found.length !== 3))
  process.exitCode = 2
