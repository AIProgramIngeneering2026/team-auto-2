const test = require('node:test')
const assert = require('node:assert/strict')
const {once} = require('node:events')
const {check} = require('./catalog')
const {fake} = require('./fake')

for (const [script,error,count] of [
  [[],null,1], [['html'],'HTTP_CONTRACT',1], [['denied'],'HTTP_CONTRACT',1],
  [['wrong'],'INVALID_DATA',1], [['badtype'],'INVALID_DATA',1],
  [['broken'],'INVALID_DATA',1], [['busy'],null,2], [['disconnect'],null,2],
  [['busy','busy','busy'],'UNAVAILABLE',3],
  [['hang','hang','hang'],'TIMEOUT',2]
]) {
  test('catalog '+(script.join('-')||'ok'),async t=>{
    const provider = fake([...script]).listen(0,'127.0.0.1')
    t.after(()=>{provider.closeAllConnections();provider.close()})
    await once(provider,'listening')
    const start = performance.now()
    const options = error==='TIMEOUT'?{attempt:300,budget:500,delay:30}:{}
    const job = await check('http://127.0.0.1:'+provider.address().port,'a1',options)
    assert.deepEqual(job,error ? {status:'failed',result:null,error}
      : {status:'done',result:{available:true},error:null})
    assert.equal(provider.calls.length,count)
    if (error==='TIMEOUT') assert.ok(Math.abs(performance.now()-start-500)<150)
  })
}
