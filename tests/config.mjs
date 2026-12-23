import test from 'node:test'
import assert from 'node:assert/strict'
import { readSpace, validWx, validDcloud, bindingMarker, cloudReady } from '../scripts/product-config.mjs'

const src = {
  id: 'one-test',
  provider: 'aliyun',
  clientSecret: 'sample-only',
  apiEndpoint: 'https://example.invalid',
  name: 'check',
  secretKey: 'excluded',
  AppSecret: 'excluded',
}
const client = {
  spaceId: src.id,
  provider: 'aliyun',
  clientSecret: src.clientSecret,
  endpoint: src.apiEndpoint,
  spaceName: src.name,
}
const array = (...items) => JSON.stringify(items)
test('CONFIG 01 | exact client-only metadata, unambiguous IDs and no disclosure of invalid input', () => {
  const a = { UNI_CLOUD_SPACES: array(src) },
    b = { UNI_CLOUD_PROVIDER: array(client) }
  for (const env of [a, b, { ...a, ...b }]) assert.deepEqual(readSpace(env), client)
  for (const env of [
    {},
    { ...b, UNI_CLOUD_SPACES: array({ ...src, id: 'two' }) },
    { UNI_CLOUD_SPACES: array(src, src) },
    { UNI_CLOUD_PROVIDER: 'invalid-config-private-value' },
    { UNI_CLOUD_SPACES: array({ ...src, apiEndpoint: 'http://example.invalid' }) },
    { UNI_CLOUD_PROVIDER: array({ ...client, provider: 'tencent' }) },
    { UNI_CLOUD_SPACES: array({ ...src, clientSecret: '' }) },
  ])
    assert.throws(
      () => readSpace(env),
      (e) => e.message.includes('阿里云') && !e.message.includes('private-value')
    )
  const wx = 'wx' + 'a'.repeat(16)
  assert(validWx({ QX_CAMPUS_APPID: wx }))
  assert(!validWx({ QX_CAMPUS_APPID: wx, QX_TEST_APPID: wx }))
  assert(!validWx({ QX_CAMPUS_APPID: 'touristappid' }))
  assert(!validDcloud({ QX_DCLOUD_APPID: '' }))
  assert(validDcloud({ QX_DCLOUD_APPID: '__UNI__TESTONLY' }))
})

test('CONFIG 02 | production schema, timer packaging and binding consistency', () => {
  assert.deepEqual(cloudReady(), { daily: true, campus: true, timers: true })
  const a = {
    UNI_CLOUD_PROVIDER: array(client),
    QX_DCLOUD_APPID: '__UNI__TESTONLY',
    QX_CAMPUS_APPID: 'wx' + 'a'.repeat(16),
  }
  assert.equal(
    bindingMarker(a),
    bindingMarker({ ...a, UNI_CLOUD_PROVIDER: undefined, UNI_CLOUD_SPACES: array(src) })
  )
  assert.notEqual(
    bindingMarker(a),
    bindingMarker({ ...a, UNI_CLOUD_PROVIDER: array({ ...client, spaceId: 'another' }) })
  )
  assert.notEqual(bindingMarker(a), bindingMarker({ ...a, QX_DCLOUD_APPID: '__UNI__OTHER' }))
})
