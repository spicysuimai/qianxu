import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = dirname(here)
const data = JSON.parse(readFileSync(resolve(here, 'gallery-data.json'), 'utf8'))
const template = readFileSync(resolve(here, 'gallery.template.html'), 'utf8')
const out = resolve(root, 'docs/实网截图')
mkdirSync(out, { recursive: true })
mkdirSync(resolve(root, 'dist'), { recursive: true })
for (const [group, [, , shots]] of data.entries()) {
  for (const [key] of shots) {
    if (!/^[a-z0-9-]+$/.test(key)) throw Error(key)
    const source = resolve(root, group ? '.local/field-ui' : '.local/native', key + '.png')
    const dest = resolve(out, key + '.png')
    if (process.argv.includes('--capture')) {
      if (!existsSync(source)) throw Error('未找到截图 ' + key)
      const buf = readFileSync(source)
      if (!group && (buf.readUInt32BE(16) !== 991 || buf.readUInt32BE(20) !== 2144))
        throw Error('高清画幅不符 ' + key)
      copyFileSync(source, dest)
    }
    readFileSync(dest)
  }
}
for (const embedded of [false, true]) {
  const images = {}
  for (const [, , shots] of data)
    for (const [k] of shots) {
      const url = '实网截图/' + k + '.png'
      images[k] = embedded
        ? 'data:image/png;base64,' + readFileSync(resolve(out, k + '.png')).toString('base64')
        : url
    }
  const content = template
    .replace('/*GALLERY*/[]', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
    .replace('/*IMAGES*/{}', () => JSON.stringify(images))
  const file = resolve(root, embedded ? 'dist/签序-课堂看图演示.html' : 'docs/实网预览.html')
  writeFileSync(file, content)
  console.log(embedded ? '单文件' : '分图版', Object.keys(images).length, Buffer.byteLength(content))
}
