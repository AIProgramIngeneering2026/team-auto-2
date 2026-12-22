const {randomUUID}=require('node:crypto')
const actions=['check_catalog','check_card','record_access']
const exact=(x,fields)=>x!==null && typeof x==='object' && !Array.isArray(x)
  && Object.keys(x).length===fields.length && fields.every(k=>Object.hasOwn(x,k))
const text=(s,n)=>typeof s==='string' && !!s.trim() && s.length<=n

function valid(a,ctx) {
  return exact(a,['action','reason','evidence','confidence']) &&
    actions.includes(a.action) && text(a.reason,500) &&
    Number.isFinite(a.confidence) && a.confidence>=0 && a.confidence<=1 &&
    Array.isArray(a.evidence) && a.evidence.length>0 &&
    a.evidence.every(e=>exact(e,['field','value']) && typeof e.field==='string' &&
      Object.hasOwn(ctx,e.field) && ctx[e.field]===e.value)
}
class MockTool {
  async suggest(ctx) {
    const bad=ctx.status==='failed'
    const field=bad?'error_code':'available'
    return {
      action:bad?'check_catalog':ctx.available?'record_access':'check_card',
      reason:bad?'Проверка не завершена. Сверьте состояние каталога.':
        ctx.available?'Материал доступен. Отметьте проверку.':'Сверьте карточку материала.',
      evidence:[{field,value:ctx[field]}], confidence:1
    }
  }
}

async function read(db,id) {
  const result=await db.query(`SELECT p.*,CASE WHEN d.choice IS NULL THEN 'pending'
    ELSE 'decided' END AS status, to_jsonb(d) AS decision FROM proposals p
    LEFT JOIN decisions d ON d.proposal_id=p.id WHERE p.job_id=$1`,[id])
  return result.rows[0]
}

function routes(tool=new MockTool(),timeout=500) {
  return async ({db,req,path,send,event,json})=>{
    const analysis=/^\/jobs\/([\da-f-]{36})\/proposal$/.exec(path)
    const decision=/^\/proposals\/([\da-f-]{36})\/decision$/.exec(path)
    if(analysis && ['GET','POST'].includes(req.method)) {
      const job=(await db.query('SELECT status,result,error,id FROM jobs WHERE id::text=$1',[analysis[1]])).rows[0]
      if(!job) return send(404,{error:'NOT_FOUND'}),true
      const {id,status}=job
      if(status==='running') return send(409,{error:'NOT_FINISHED'}),true
      const previous=await read(db,id)
      if(previous || req.method==='GET') {
        event(req.method==='GET'?'proposal.read':'analysis',id,previous?'found':'ABSENT',previous?.id)
        send(previous?200:404,previous||{error:'NO_PROPOSAL'})
        return true
      }
      const ctx=Object.freeze(status==='done'?{status,available:job.result.available}:
        {status,error_code:job.error})
      let timer,advice
      const deadline=Symbol('expired')
      try {
        advice=await Promise.race([tool.suggest(ctx),new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(deadline),timeout)
        })])
      } catch(e) {
        const error=e===deadline?'TOOL_TIMEOUT':'TOOL_FAILED'
        event('analysis',id,error)
        send(e===deadline?504:502,{error})
        return true
      } finally {clearTimeout(timer)}
      if(!valid(advice,ctx)) {
        event('analysis',id,'INVALID_ADVICE')
        send(502,{error:'INVALID_ADVICE'})
        return true
      }
      await db.query('INSERT INTO proposals VALUES ($1,$2,$3) ON CONFLICT(job_id) DO NOTHING',
        [randomUUID(),id,advice])
      const saved=await read(db,id)
      event('analysis',id,'saved',saved.id)
      send(200,saved)
      return true
    }
    if(decision && req.method==='POST') {
      const body=await json(req)
      if(!exact(body,['choice','comment']) || !['accept','reject'].includes(body.choice)
        || !text(body.comment,500)) return send(400,{error:'INVALID_DECISION'}),true
      const p=(await db.query('SELECT * FROM proposals WHERE id::text=$1',[decision[1]])).rows[0]
      if(!p) return send(404,{error:'NO_PROPOSAL'}),true
      await db.query('INSERT INTO decisions(proposal_id,choice,comment) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
        [p.id,body.choice,body.comment])
      const saved=await read(db,p.job_id)
      const same=saved.decision.choice===body.choice && saved.decision.comment===body.comment
      event('decision',p.job_id,same?body.choice:'CONFLICT',p.id)
      send(same?200:409,same?saved:{error:'FINAL'})
      return true
    }
    return false
  }
}
module.exports={routes,MockTool,valid}
