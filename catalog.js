const {setTimeout: pause} = require('node:timers/promises')
const {performance} = require('node:perf_hooks')

const fail = error => ({status:'failed', result:null, error})

async function check(base, id, {attempt=600, budget=1400, tries=3, delay=50, correlation='local'}={}) {
  if (!/^[a-zA-Z0-9_-]{1,60}$/.test(id)) return fail('BAD_ID')
  const end = performance.now() + budget
  for (let n=1; n<=tries; n++) {
    const left = Math.floor(end-performance.now())
    if (left < 1) return fail('TIMEOUT')
    const signal = AbortSignal.timeout(Math.min(attempt,left))
    let error
    try {
      const r = await fetch(new URL('/materials/'+id, base), {
        signal, redirect:'manual', headers:{'x-correlation-id':correlation}
      })
      if (r.status !== 200 || r.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        await r.body?.cancel()
        if (r.status !== 503) return fail('HTTP_CONTRACT')
        error = 'UNAVAILABLE'
      } else {
        const data = await r.json()
        if (data?.id !== id || typeof data.available !== 'boolean') return fail('INVALID_DATA')
        return {status:'done', result:{available:data.available}, error:null}
      }
    } catch (e) {
      if (e instanceof SyntaxError) return fail('INVALID_DATA')
      error = signal.aborted ? 'TIMEOUT' : 'NETWORK'
    }
    if (n === tries || performance.now()+delay >= end) return fail(error)
    await pause(delay)
  }
}
module.exports = {check}
