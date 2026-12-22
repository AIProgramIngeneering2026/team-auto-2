const http = require('node:http')
function fake(script=[]) {
  const calls = []
  const server = http.createServer((req,res)=>{
    const id = req.url.split('/').pop()
    calls.push({id,correlation:req.headers['x-correlation-id']})
    const mode = script.shift() ?? id
    if (mode === 'hang') return
    if (mode === 'disconnect') return req.socket.destroy()
    const status = {busy:503, denied:403}[mode] || 200
    res.writeHead(status, {'Content-Type':mode==='html'?'text/html':'application/json; charset=utf-8'})
    res.end(mode==='broken' ? '{' : JSON.stringify({
      id:mode==='wrong' ? id+'-other' : id,
      available:mode==='badtype' ? 'yes' : id!=='missing'
    }))
  })
  server.calls = calls
  return server
}
if (require.main === module) fake().listen(9090,'0.0.0.0')
module.exports = {fake}
