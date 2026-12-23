/** Offline observer: reads only bytes supplied by this computer and a fixed demonstration.
 * No platform imports, no activity directory, no network client, no file writes. */
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { parseStrict, files } from '../verify/reader.mjs'
import { verifierHash } from '../verify/control.mjs'
import { inspect } from '../verify/verify.mjs'
import { checkArchive, checkOwn, checkSupplement } from './evidence.mjs'
const { round: sample } = JSON.parse(
  readFileSync(new URL('../../docs/quicknet/featured.json', import.meta.url))
)
if (!Number.isSafeInteger(sample) || sample < 1) throw Error('公开样本轮次错误')
const max = 1048576
const sha = (data) => createHash('sha256').update(data).digest('hex')
const check = (ok, m) => {
  if (!ok) throw new Error(m)
}
const strict = (str, n = 1) => {
  check(typeof str === 'string' && Buffer.byteLength(str) <= max * n, '文件超过大小限制')
  return parseStrict(Buffer.from(str))
}
function comparison(prior, bundle) {
  const r = prior.receipt ?? prior
  check(r?.C && r.posted, '请导入事前自行保存的完整 receipt.json 或封存包')
  check(
    sha(JSON.stringify(bundle.receipt)) === sha(JSON.stringify(r)) &&
      (!prior.trust || sha(JSON.stringify(prior.trust)) === sha(JSON.stringify(bundle.trust))),
    '所附签收与事前自存副本不一致，请保留双方材料'
  )
  if (prior.changes) {
    const s = inspect(prior)
    check(!s.changes?.error && s.changes?.seated && [0, 2, 8].includes(s.code), '历史副本未通过独立核对')
    const after = bundle.changes
    check(
      Array.isArray(after?.events) &&
        after.events.length >= prior.changes.events.length &&
        JSON.stringify(after.events.slice(0, prior.changes.events.length)) ===
          JSON.stringify(prior.changes.events) &&
        after.head[0][5] >= prior.changes.head[0][5] &&
        (!prior.changes.head[0][6] || JSON.stringify(after) === JSON.stringify(prior.changes)),
      '本次进度比自存副本短、倒退或已有事件发生变化'
    )
  }
  return prior.changes ? '自存签收与历次变更一致，未发现回退' : '与自存的事前完整签收一致'
}
export function evaluate({ sources, anchors = {}, reference, trace, personal, projection, supplements }) {
  check(
    sources && typeof sources === 'object' && !Array.isArray(sources) && Object.keys(sources).length,
    '请先选择复核材料'
  )
  const all = 'bundle' in sources
  check(!all || Object.keys(sources).length === 1, '整包和分文件请分开导入')
  const bundle = all ? strict(sources.bundle, 6) : {}
  if (!all)
    for (const [name, raw] of Object.entries(sources)) {
      check(files.includes(name), '未知材料')
      bundle[name] = strict(raw)
    }
  check(bundle && typeof bundle === 'object' && !Array.isArray(bundle), '合并包无效')
  const options = {}
  for (const key of ['rid', 'fingerprint', 'authorityKey']) {
    if (anchors[key]) options[key] = anchors[key]
  }
  if (anchors.approval) options.approval = strict(anchors.approval)
  if (trace) {
    check(/^QX-\d{3}$/.test(trace), '票号格式为 QX-001')
    options.trace = trace
  }
  if (!all && sources.trust) options.T = sha(sources.trust)
  const report = inspect(bundle, options)
  if (reference && report.replay?.C) {
    try {
      report.compared = comparison(strict(reference, 6), bundle)
    } catch (e) {
      Object.assign(report, {
        summary: e.message,
        ok: false,
        certified: false,
        code: 3,
        compared: '留存证据出现冲突或缺失',
      })
    }
  }
  const r = report.replay
  if ((personal || projection || supplements) && [0, 2, 6, 8].includes(report.code)) {
    const extra = []
    if (!r.C || !r.F) {
      Object.assign(report, { code: 2, ok: false, certified: false, summary: '尚未取得可核对的完整签收' })
    } else {
      try {
        const journal = projection ? strict(projection, 3) : null
        if (journal) {
          check(Object.keys(journal).sort().join(' ') === 'journal reviews', '匿名留档字段不符')
          extra.push(checkArchive(bundle, journal))
        }
        if (supplements) extra.push(checkSupplement(bundle, strict(supplements)))
        if (personal) {
          const result = checkOwn(bundle, strict(personal, 4), journal)
          report.personalCheck = result.text
          if (result.incomplete)
            Object.assign(report, { code: 2, ok: false, certified: false, summary: '有较新记录尚待核对' })
        }
        report.supplementary = extra
      } catch {
        // Never echo private input or details of a failed receipt in public reports.
        Object.assign(report, {
          code: 3,
          ok: false,
          certified: false,
          summary: '附加核对不通过，保留原件并分别核对材料',
        })
        if (personal)
          report.personalCheck = '本人回执或配套记录未通过核对。请确认文件完整、场次相同且已取得最新状态。'
      }
    }
  }
  if (r.G) {
    report.rid = bundle.trust.rid
    report.seats = bundle.receipt.R[5]
    report.count = bundle.receipt.M?.length
    report.rule = bundle.receipt.R[7]
  }
  return report
}
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/page.js', ['page.js', 'text/javascript']],
  ['/page.css', ['page.css', 'text/css']],
  ['/site.css', ['../../ceremony/web/site.css', 'text/css']],
  ['/mark.png', ['../../src/static/mark.png', 'image/png']],
  ['/fern.jpg', ['../../src/static/fern.jpg', 'image/jpeg']],
])
export async function observer() {
  let url
  const server = createServer(
    { maxHeaderSize: 8192, headersTimeout: 10000, requestTimeout: 15000 },
    async (req, res) => {
      const answer = (data, status = 200, type = 'application/json') => {
        const payload = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data))
        res.writeHead(status, {
          'Content-Type': type + '; charset=utf-8',
          'Content-Length': payload.length,
          'Content-Security-Policy':
            "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
          'Cache-Control': 'no-store',
          'X-Frame-Options': 'DENY',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
        })
        res.end(payload)
      }
      try {
        check(
          req.headers.host === url.host && (!req.headers.origin || req.headers.origin === url.origin),
          '仅支持本机打开'
        )
        if (req.method === 'GET') {
          if (req.url === '/version') return answer({ hash: verifierHash(), sample })
          if (req.url === '/sample')
            return answer(
              readFileSync(new URL('../../docs/quicknet/' + sample + '/bundle.json', import.meta.url))
            )
          const item = assets.get(req.url)
          if (item) return answer(readFileSync(new URL(item[0], import.meta.url)), 200, item[1])
          return answer({}, 404)
        }
        check(
          req.method === 'POST' &&
            req.url === '/inspect' &&
            req.headers.origin === url.origin &&
            req.headers['content-type'] === 'application/json' &&
            req.headers['x-qx-observer'] === '2',
          '仅接受本机复核台请求'
        )
        const pieces = []
        let n = 0
        for await (const p of req) {
          n += p.length
          check(n <= 32 * max, '请求过大')
          pieces.push(p)
        }
        answer(evaluate(parseStrict(Buffer.concat(pieces))))
      } catch (e) {
        answer(
          {
            error:
              e.code || e instanceof SyntaxError || e instanceof TypeError
                ? '文件无法读取，检查 UTF-8、JSON 格式和完整性'
                : e.message?.slice(0, 280),
          },
          400
        )
      }
    }
  )
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  url = new URL('http://127.0.0.1:' + server.address().port)
  return {
    origin: url.origin,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const app = await observer()
  console.log('签序 · 离线复核台\n' + app.origin)
  if (process.argv.includes('--open') && process.platform === 'win32') {
    const p = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', app.origin], {
      windowsHide: true,
      stdio: 'ignore',
    })
    p.on('error', () => console.log('请手动打开上面的本机地址。'))
    p.unref()
  }
  process.once('SIGINT', app.close)
  process.once('SIGTERM', app.close)
}
