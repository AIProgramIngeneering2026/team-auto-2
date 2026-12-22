const {once}=require('node:events')
const {randomUUID}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')
const {connect,migrate}=require('./store')
const {app}=require('./server')
const {fake}=require('./fake')

async function setup(t,extensions) {
  const db=connect()
  await migrate(db)
  const log=[], token=randomUUID()
  const provider=fake().listen(0,'127.0.0.1')
  await once(provider,'listening')
  const server=app({db,token,extensions,base:'http://127.0.0.1:'+provider.address().port,
    log:s=>log.push(JSON.parse(s))}).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{
    for(const s of [server,provider]){s.closeAllConnections();s.close()}
    await db.end()
  })
  async function request(path,data,auth=token) {
    const r=await fetch('http://127.0.0.1:'+server.address().port+path,{
      headers:{authorization:'Bearer '+auth},method:data?'POST':'GET',body:JSON.stringify(data)})
    return {code:r.status,body:await r.json(),cid:r.headers.get('x-correlation-id')}
  }
  async function job(material) {
    const create=await request('/jobs',{material,document:'FAKE_SECRET_DO_NOT_LOG'})
    for(let i=0;i<120;i++) {
      await pause(25)
      const read=await request('/jobs/'+create.body.id)
      if(read.body.status!=='running') return {create,read}
    }
    throw Error('job deadline exceeded')
  }
  return {db,log,provider,token,request,job}
}
module.exports={setup}
