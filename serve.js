import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { handle } from './app.js'

const port = Number(process.env.PORT || 4188)
createServer(async (req, res) => {
  try {
    const opts = { method:req.method, headers:req.headers }
    if (!['GET','HEAD'].includes(req.method)) Object.assign(opts, {body:req, duplex:'half'})
    const request = new Request('http://' + req.headers.host + req.url, opts)
    const response = await handle(request, process.env, path => readFile('.' + path))
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch {
    res.writeHead(500)
    res.end('Could not serve request')
  }
}).listen(port, '127.0.0.1', () => console.log('SANKH Live at http://127.0.0.1:' + port))
