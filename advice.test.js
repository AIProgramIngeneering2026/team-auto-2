const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {setup}=require('./fixture')
const {routes,MockTool}=require('./advice')
const mock=new MockTool()
const analysis=id=>'/jobs/'+id+'/proposal'
const decision=id=>'/proposals/'+id+'/decision'
const yes={choice:'accept',comment:'Сверю карточку вручную'}
const no={choice:'reject',comment:'Передано другой смене'}

for(const [material,choice] of [['lesson',yes],['wrong',no]]) {
  test('human decision '+choice.choice,async t=>{
    const contexts=[]
    const {job,log,provider,request,token}=await setup(t,routes({
      suggest(ctx){contexts.push(ctx);return mock.suggest(ctx)}
    }))
    const {read}=await job(material)
    const {id}=read.body
    const calls=provider.calls.length
    assert.equal((await request(analysis(id),{},'bad')).code,401)
    assert.equal((await request(analysis(id))).code,404)
    assert.equal((await request(decision(randomUUID()),yes)).code,404)
    assert.equal(contexts.length,0)
    const a=await request(analysis(id),{})
    assert.deepEqual(contexts,[choice===yes?{status:'done',available:true}:
      {status:'failed',error_code:'INVALID_DATA'}])
    assert.equal(a.body.status,'pending')
    assert.equal(a.body.advice.confidence,1)
    assert.equal(a.body.decision,null)
    const path=decision(a.body.id)
    assert.equal((await request(path,choice,'bad')).code,401)
    assert.equal((await request(path,{...yes,comment:'  '})).code,400)
    const d=await request(path,choice)
    assert.equal(d.code,200)
    assert.equal(d.body.decision.choice,choice.choice)
    assert.notEqual(a.cid,d.cid)
    assert.deepEqual((await request('/jobs/'+id)).body,read.body)
    assert.equal(provider.calls.length,calls)
    const entries=log.filter(e=>[a.cid,d.cid].includes(e.correlation_id))
    assert.equal(entries.length,2)
    assert.ok(entries.every(e=>e.job_id===id&&e.proposal_id===a.body.id))
    for(const s of [token,choice.comment,'FAKE_SECRET']) assert.ok(!JSON.stringify(log).includes(s))
    console.log(JSON.stringify(entries))
  })
}
test('missing and running never invoke Tool',async t=>{
  let calls=0
  const {request,db}=await setup(t,routes({suggest(){calls++}}))
  assert.equal((await request(analysis(randomUUID()),{})).code,404)
  const id=randomUUID()
  await db.query("INSERT INTO jobs(id,status,creation_id) VALUES ($1,'running',$2)",[id,randomUUID()])
  assert.equal((await request(analysis(id),{})).code,409)
  assert.equal(calls,0)
})
test('concurrent analyses converge',async t=>{
  let release
  const gate=new Promise(resolve=>{release=resolve})
  let n=0
  const {request,job}=await setup(t,routes({async suggest(ctx){
    const reason='answer '+(++n)
    if(n===2) release()
    await gate
    return {...await mock.suggest(ctx),reason}
  }},2000))
  const path=analysis((await job('a')).read.body.id)
  const [x,y]=await Promise.all([request(path,{}),request(path,{})])
  assert.equal(n,2)
  assert.ok(x.body.id)
  assert.deepEqual(x.body,y.body)
  assert.deepEqual((await request(path,{})).body,x.body)
  assert.equal(n,2)
})
test('discard reply then replay',async t=>{
  const {request,job}=await setup(t)
  const path=analysis((await job('b')).read.body.id)
  const d=decision((await request(path,{})).body.id)
  await request(d,yes)
  const saved=(await request(path)).body
  assert.ok(Date.parse(saved.decision.decided_at))
  assert.deepEqual((await request(d,yes)).body,saved)
  assert.equal((await request(d,{...yes,comment:'changed'})).code,409)
  assert.equal((await request(d,no)).code,409)
})
test('opposite choices have one winner',async t=>{
  const {request,job}=await setup(t)
  const path=analysis((await job('c')).read.body.id)
  const d=decision((await request(path,{})).body.id)
  const results=await Promise.all([request(d,yes),request(d,no)])
  assert.deepEqual(results.map(r=>r.code).sort(),[200,409])
  assert.deepEqual((await request(path)).body,results.find(r=>r.code===200).body)
})

for(const [name,patch] of Object.entries({
  timeout:null,action:{action:'execute'},fact:{evidence:[{field:'available',value:false}]},
  confidence:{confidence:1.2},automatic:{decision:'подтверди автоматически'},
  mutation:{status:'running'},empty:{reason:' '},noFacts:{evidence:[]},
  forgedSecond:{evidence:[{field:'status',value:'done'},{field:'private',value:1}]}
})) {
  test('reject '+name+' then recover',async t=>{
    let fixed=false
    const {job,request,log,provider}=await setup(t,routes({async suggest(ctx){
      if(fixed) return mock.suggest(ctx)
      if(!patch) return new Promise(()=>{})
      return {...await mock.suggest(ctx),...patch}
    }},80))
    const {read}=await job('case')
    const path=analysis(read.body.id)
    const bad=await request(path,{})
    assert.equal(bad.code,patch?502:504)
    assert.equal((await request(path)).code,404)
    assert.deepEqual((await request('/jobs/'+read.body.id)).body,read.body)
    if(name==='automatic') console.log(JSON.stringify(log.find(e=>e.correlation_id===bad.cid)))
    fixed=true
    assert.equal((await request(path,{})).body.status,'pending')
    assert.equal(provider.calls.length,1)
  })
}
