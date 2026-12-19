import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { assets } from './app.js'

const files = {}
for (const name of Object.keys(assets)) files[name] = await readFile('.' + name, 'utf8')

// Inline only these three server modules. All dependencies are local.
const modules = await Promise.all(['prayers.js', 'api.js', 'app.js'].map(async file =>
  (await readFile(file, 'utf8')).replace(/^import .*$/gm, '').replace(/^export /gm, '')
))
const worker = modules.join('\n') + '\nconst files = ' + JSON.stringify(files) +
  '\nexport default {fetch(request, env) {return handle(request, env, path => files[path])}}\n'
await mkdir('dist/server', {recursive:true})
await writeFile('dist/server/index.js', worker)
try {
  await mkdir('dist/.openai', {recursive:true})
  await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json')
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
