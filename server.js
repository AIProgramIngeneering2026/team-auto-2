const http=require('node:http')
const {randomUUID}=require('node:crypto')
const {check}=require('./catalog')
const {connect,migrate}=require('./store')

async function json(req) {
  const parts=[]
  let bytes=0
  for await (const chunk of req) {
    if ((bytes+=chunk.length)>8192) return null
    parts.push(chunk)
  }
  try {return JSON.parse(Buffer.concat(parts).toString())} catch {return null}
}

function app({db,token,base,log=console.log,extensions=require('./advice').routes()}) {
  if(!token || !base) throw Error('Set OPERATOR_TOKEN and CATALOG_URL')
  return http.createServer(async(req,res)=>{
    const cid=randomUUID()
    res.setHeader('x-correlation-id',cid)
    const send=(code,data)=>{
      res.writeHead(code,{'Content-Type':'application/json'})
      res.end(JSON.stringify(data))
    }
    const event=(operation,job_id,outcome,proposal_id)=>log(JSON.stringify({
      time:new Date().toISOString(),level:/^[A-Z]/.test(outcome)?'warn':'info',
      correlation_id:cid,job_id,operation,outcome,proposal_id
    }))
    const path=req.url.split('?')[0]
    try {
      if(path==='/live') return send(200,{live:true,pid:process.pid})
      if(path==='/ready') {
        await db.query('SELECT id FROM jobs LIMIT 0')
        return send(200,{ready:true})
      }
      if(req.headers.authorization!=='Bearer '+token) return send(401,{error:'AUTH'})
      if(req.method==='POST' && path==='/jobs') {
        const input=await json(req)
        if(typeof input?.material!=='string'|| !/^[\w-]{1,60}$/.test(input.material))
          return send(400,{error:'BAD_ID'})
        const id=randomUUID()
        await db.query("INSERT INTO jobs(id,status,creation_id) VALUES ($1,'running',$2)",[id,cid])
        event('create',id,'accepted')
        send(202,{id,status:'running'})
        setImmediate(async()=>{
          event('catalog.start',id,'running')
          try {
            const j=await check(base,input.material,{correlation:cid})
            await db.query('UPDATE jobs SET status=$2,result=$3,error=$4 WHERE id=$1',
              [id,j.status,j.result,j.error])
            event('catalog.finish',id,j.error||j.status)
          } catch {event('catalog.finish',id,'STORAGE_ERROR')}
        })
        return
      }
      const match=/^\/jobs\/([\da-f-]{36})$/.exec(path)
      if(req.method==='GET' && match) {
        const row=(await db.query('SELECT id,status,result,error FROM jobs WHERE id::text=$1',[match[1]])).rows[0]
        event('read',row?.id,row?.status||'NOT_FOUND')
        return row ? send(200,row) : send(404,{error:'NOT_FOUND'})
      }
      if(await extensions({db,req,path,send,event,json})) return
      send(404,{error:'NOT_FOUND'})
    } catch {
      event('request',undefined,'UNAVAILABLE')
      if(!res.headersSent) send(503,path==='/ready'?{ready:false}:{error:'UNAVAILABLE'})
    }
  })
}
async function start() {
  const db=connect()
  await migrate(db)
  app({db,token:process.env.OPERATOR_TOKEN,base:process.env.CATALOG_URL})
    .listen(Number(process.env.PORT||8080),'0.0.0.0')
}
if(require.main===module) start().catch(()=>{console.error('startup failed');process.exit(1)})
module.exports={app}
