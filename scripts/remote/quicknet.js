// Included server-side only. Never use a mirror-selected latest round.
const mirrors = ['https://api.drand.sh', 'https://api2.drand.sh', 'https://drand.cloudflare.com', 'https://api3.drand.sh']
async function fetchRound(round) {
  ensure(Number.isSafeInteger(round) && round > 0)
  for (const site of mirrors) {
    try {
      const response = await fetch(site + '/' + quick.chainHash + '/public/' + round, {
        headers: {accept:'application/json'}, redirect:'error', signal:AbortSignal.timeout(3500),
      })
      if (!response.ok) { await response.body?.cancel(); continue }
      const body = await response.text()
      if (body.length > 4096) continue
      const raw = JSON.parse(body)
      const candidate = {version:2, chainHash:quick.chainHash, scheme:quick.scheme, round:raw.round, signature:raw.signature}
      const digest = verifyBeaconFile(candidate, round)
      if (raw.randomness && raw.randomness !== digest) continue
      return candidate
    } catch { /* Only the other mirrors for this exact round can be tried. */ }
  }
  throw Error('等待约定轮信标')
}
