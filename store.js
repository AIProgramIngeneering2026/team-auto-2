const {Pool}=require('pg')
const fs=require('node:fs')
function connect() {
  const db=new Pool({connectionString:process.env.DATABASE_URL,
    connectionTimeoutMillis:1000, query_timeout:2000, statement_timeout:1800})
  db.on('error',()=>console.error(JSON.stringify({level:'warn',event:'db_disconnected'})))
  return db
}
async function migrate(db) {
  const c=await db.connect()
  try {
    await c.query('BEGIN')
    await c.query('SELECT pg_advisory_xact_lock(604078)')
    await c.query('CREATE TABLE IF NOT EXISTS migrations (name text primary key)')
    for(const name of fs.readdirSync(__dirname).filter(n=>/^\d{3}\.sql$/.test(n)).sort()) {
      if((await c.query('SELECT 1 FROM migrations WHERE name=$1',[name])).rowCount) continue
      await c.query(fs.readFileSync(__dirname+'/'+name,'utf8'))
      await c.query('INSERT INTO migrations VALUES ($1)',[name])
    }
    await c.query('COMMIT')
  } catch(e) {
    await c.query('ROLLBACK')
    throw e
  } finally { c.release() }
}
module.exports={connect,migrate}
