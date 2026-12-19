import { api } from './api.js'

export const assets = {
  '/index.html': 'text/html',
  '/style.css': 'text/css',
  '/conch.svg': 'image/svg+xml',
  '/main.js': 'text/javascript',
  '/prayers.js': 'text/javascript',
  '/match.js': 'text/javascript',
  '/listener.js': 'text/javascript',
}

// Both the development server and hosted worker use this exact route list.
export async function handle(request, env, read) {
  const path = new URL(request.url).pathname
  if (path.startsWith('/api/')) return api(request, env)
  const name = path === '/' ? '/index.html' : path
  if (!Object.hasOwn(assets, name)) return new Response('Not found', {status:404})
  const headers = {
    'Content-Type': assets[name] + '; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache',
    'Permissions-Policy': 'microphone=(self)',
    'Referrer-Policy': 'no-referrer',
  }
  return new Response(request.method === 'HEAD' ? null : await read(name), {headers})
}
