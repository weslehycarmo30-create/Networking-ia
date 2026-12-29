// Serves a Vite build under /Networking-ia/ like GitHub Pages. Usage: node serve-pages.mjs <dist> <port>
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
const [dist, port] = process.argv.slice(2)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' }
createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/Networking-ia/, '') || '/'
  if (path.endsWith('/')) path += 'index.html'
  const file = join(dist, normalize(path).replace(/^([/\\])+/, ''))
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }); res.end(body) }
  catch { res.writeHead(404); res.end('not found') }
}).listen(Number(port), () => console.log('ready', port))
