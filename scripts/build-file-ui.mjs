/** Pack the six already compiled H5 routes for a file: document.
 * The caller supplies the fixtureCloud bridge, storage and #app mount.
 * No server, filesystem paths, dynamically loaded modules or auxiliary files.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const project = fileURLToPath(new URL('../', import.meta.url))
const mime = {
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  woff: 'font/woff',
  woff2: 'font/woff2',
}
const norm = (s) => s.replaceAll('\\', '/')

function frameRoutes() {
  // A srcdoc URL inherits the outer file as its base. Vue Router writes
  // "#/..." through the history API, which would otherwise load the parent
  // recursively in the frame. Only local hash navigation is rewritten.
  const frameUrl = location.href.split('#')[0]
  if (frameUrl !== 'about:srcdoc') return
  for (const action of ['pushState', 'replaceState']) {
    const update = history[action].bind(history)
    history[action] = (state, title, target) =>
      update(state, title, typeof target === 'string' && target.startsWith('#') ? frameUrl + target : target)
  }
}

export async function buildFileUI(dir = '.local/campus-tests/unbound/h5', bridge = 'fixtureCloud') {
  const root = resolve(project, dir)
  const names = new Set(JSON.parse(readFileSync(join(root, '.qx-generated'), 'utf8')).map(norm))
  const read = (name) => {
    assert(names.has(name) && !name.includes('..') && /^[\w./-]+$/.test(name) && !name.startsWith('/'), name)
    return readFileSync(join(root, name))
  }
  const html = read('index.html').toString()
  const entry = html.match(/<script\b[^>]+src="\/([^"]+\.js)"/)?.[1]
  assert(names.has(entry), 'No active H5 entry. Run node scripts/build-campus.mjs --fixture first.')
  const media = Object.create(null)
  for (const name of names) {
    const type = mime[name.split('.').pop()]
    if (type) media['/' + name] = 'data:' + type + ';base64,' + read(name).toString('base64')
  }
  const sheets = new Set([...html.matchAll(/href="\/([^"]+\.css)"/g)].map((m) => m[1]))
  for (const name of names) if (name.endsWith('.css')) sheets.add(name)
  const css = Array.from(sheets, (name) => read(name).toString())
    .join('\n')
    .replace(/url\(\s*['"]?([^"')]+)['"]?\s*\)/g, (all, url) => {
      if (url.startsWith('data:')) return all
      const key = new URL(url, 'https://local.invalid/' + entry).pathname
      assert(media[key], 'Unbundled CSS resource ' + url)
      return 'url(' + media[key] + ')'
    })
  assert(!/@import\b|<\/style/i.test(css))
  const packed = await build({
    entryPoints: [join(root, entry)],
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    format: 'iife',
    legalComments: 'inline',
    minify: true,
    write: false,
    metafile: true,
    plugins: [
      {
        name: 'inline-h5',
        setup(ctx) {
          ctx.onLoad({ filter: /\.js$/ }, ({ path }) => {
            const name = norm(relative(root, path))
            let source = read(name).toString()
            if (name === entry) {
              // The Vite helper would otherwise prepend root-relative links to the
              // document for every route. esbuild includes those imports below.
              let routes = 0
              source = source.replace(/__vite__mapDeps\(\[[\d,\s]*\]\)/g, () => {
                routes++
                return '[]'
              })
              assert.equal(routes, 6)
            } else {
              source = source
                .replace(
                  /"\/static\/"\+([\w$.]+)\+"(-tile)?\.jpg"/g,
                  (_, cover, tile) => '__qxMedia["/static/" + ' + cover + ' + "' + (tile || '') + '.jpg"]'
                )
                .replace(/"\/static\/[\w.-]+"/g, (raw) => {
                  assert(media[JSON.parse(raw)], 'Unbundled image ' + raw)
                  return '__qxMedia[' + raw + ']'
                })
            }
            return { contents: source, loader: 'js' }
          })
        },
      },
    ],
  })
  assert.equal(packed.outputFiles.length, 1)
  assert(!Object.values(packed.metafile.outputs).some((out) => out.imports.length))
  const source = packed.outputFiles[0].text
  assert(['webCloud', 'fixtureCloud'].includes(bridge) && source.includes(bridge), 'Unexpected H5 bridge')
  assert(!/\bimport\(|\bimport\.meta\b/.test(source))
  const js = (
    ';(' +
    frameRoutes.toString() +
    ')();\n;(()=>{const __qxMedia=' +
    JSON.stringify(media) +
    ';\n' +
    source +
    '\n})();'
  ).replace(/<\/script/gi, '<\\/script')
  return { js, css }
}
