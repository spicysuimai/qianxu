export const topInset = () => 0
export function getEngine() {
  if (typeof globalThis.QxRecord?.replay !== 'function')
    throw Error('当前浏览器缺少必要能力，请使用支持大整数的新版浏览器或桌面复核台。')
  return globalThis.QxRecord
}
export function backToTop() {
  const p = document.querySelector('.tabs')
  if (p && (window.innerWidth <= 880 || p.getBoundingClientRect().top < 0))
    p.scrollIntoView({ block: 'start' })
}
export function saveFile(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return '已请求保存匿名公开材料，请在浏览器下载记录中查看。'
}
