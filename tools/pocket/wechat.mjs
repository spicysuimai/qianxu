export const topInset = () => uni.getMenuButtonBoundingClientRect().bottom + 3
export function getEngine() {
  try {
    const v = require('../../common/pocket-core.js')
    if (typeof v.replay === 'function') return v
  } catch {}
  throw Error('当前微信运行环境不支持本机验算，请用新版浏览器或桌面复核台。')
}
export function backToTop() {
  uni
    .createSelectorQuery()
    .select('.tabs')
    .boundingClientRect()
    .selectViewport()
    .scrollOffset()
    .exec(([box, scroll]) => {
      if (box && scroll)
        uni.pageScrollTo({ scrollTop: Math.max(0, scroll.scrollTop + box.top - topInset() - 6), duration: 0 })
    })
}
export function saveFile(name, data) {
  const filePath = wx.env.USER_DATA_PATH + '/' + name
  return new Promise((ok, no) =>
    uni.getFileSystemManager().writeFile({
      filePath,
      data,
      encoding: 'utf8',
      fail: no,
      success: () => {
        ok('已保存至小程序本地目录。清理数据会移除文件。')
        uni.showModal({ title: '已保存公开材料', content: filePath, showCancel: false })
      },
    })
  )
}
