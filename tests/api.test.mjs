import test from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../api.js'

const env = { GEMINI_API_KEY: 'test-only' }
const origin = 'https://example.test'
const wav = Buffer.alloc(44 + 3 * 16000 * 2)
wav.write('RIFF')
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(16000, 24)
wav.writeUInt32LE(32000, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write('data', 36)
wav.writeUInt32LE(wav.length - 44, 40)
const clip = { audio: wav.toString('base64'), prayerId: 'gayatri', mimeType: 'audio/wav' }
const listen = (body = clip, headers = {}) => new Request(origin + '/api/listen', {
  method: 'POST',
  headers: { origin, 'content-type': 'application/json', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
})
const answer = index => Response.json({
  candidates: [{ content: { parts: [{ text: JSON.stringify({ index }) }] } }],
})

test('status reports configuration without returning credentials', async () => {
  const request = new Request(origin + '/api/status')
  assert.deepEqual(await (await api(request)).json(), { gemini: false })
  assert.deepEqual(await (await api(request, env)).json(), { gemini: true })
  assert.equal((await api(listen())).status, 503)
  assert.equal((await api(new Request(origin + '/api/listen'), env)).status, 405)
  assert.equal((await api(new Request(origin + '/api/other'), env)).status, 404)
})

test('reject invalid inputs before a Gemini request', async t => {
  const mock = t.mock.method(globalThis, 'fetch', () => answer(-1))
  const bad = Buffer.from(wav)
  bad.writeUInt32LE(1, 40)
  const cases = [
    [listen(clip, { origin: 'https://other.test' }), 403],
    [listen(clip, { origin: '' }), 403],
    [listen(clip, { 'content-type': 'text/plain' }), 415],
    [listen(clip, { 'content-length': '300000' }), 413],
    [listen('a'.repeat(230000)), 413],
    [listen('invalid-json'), 400],
    [listen({ ...clip, prayerId: 'unknown' }), 400],
    [listen({ ...clip, mimeType: 'audio/webm' }), 400],
    [listen({ ...clip, audio: bad.toString('base64') }), 400],
    [listen({ ...clip, audio: '%%%%' }), 400],
  ]
  for (const [request, status] of cases) assert.equal((await api(request, env)).status, status)
  assert.equal(mock.mock.callCount(), 0)
})

test('send only the selected prayer with WAV and accept bounded integer results', async t => {
  let index
  const mock = t.mock.method(globalThis, 'fetch', async () => answer(index))
  for (index of [-1, 0, 1, 2, 3, 4, -2, '1', 0.5, null]) {
    const response = await api(listen({ ...clip, prompt: 'untrusted extra text' }), env)
    if (Number.isInteger(index) && index >= -1 && index <= 3) assert.deepEqual(await response.json(), { index })
    else assert.equal(response.status, 502)
  }
  const [url, init] = mock.mock.calls[0].arguments
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent')
  assert.equal(init.headers['x-goog-api-key'], env.GEMINI_API_KEY)
  const { contents, generationConfig } = JSON.parse(init.body)
  const [prompt, data] = contents[0].parts
  assert.match(prompt.text, /भर्गो/)
  assert.doesNotMatch(prompt.text, /untrusted|वक्रतुण्ड|त्र्यम्बकं/)
  assert.deepEqual(data.inlineData, { mimeType: 'audio/wav', data: clip.audio })
  assert.equal(generationConfig.responseMimeType, 'application/json')
  assert.equal(generationConfig.responseJsonSchema.properties.index.maximum, 3)
})

test('hide upstream failures and handle quota errors and timeouts', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw Error('internal details') })
  const response = await api(listen(), env)
  assert.equal(response.status, 502)
  assert.doesNotMatch(await response.text(), /internal details/)
  mock.mock.mockImplementation(async () => new Response('invalid'))
  assert.equal((await api(listen(), env)).status, 502)
  mock.mock.mockImplementation(async () => new Response('failure', { status: 429 }))
  assert.equal((await api(listen(), env)).status, 429)
  t.mock.method(globalThis, 'setTimeout', fn => { fn() })
  mock.mock.mockImplementation(async (_, init) => init.signal.throwIfAborted())
  assert.equal((await api(listen(), env)).status, 504)
})

test('per-client and per-worker rate limits expire after one minute', async t => {
  let now = Date.now() + 61000
  t.mock.method(Date, 'now', () => now)
  const mock = t.mock.method(globalThis, 'fetch', async () => answer(2))
  const send = async i => (await api(listen(clip, { 'cf-connecting-ip': '192.0.2.' + i }), env)).status
  for (let i = 0; i < 24; i++) assert.equal(await send(1), 200)
  assert.equal(await send(1), 429)
  for (let i = 2; i < 68; i++) assert.equal(await send(i), 200)
  assert.equal(await send(68), 429)
  assert.equal(mock.mock.callCount(), 90)
  now += 60000
  assert.equal(await send(1), 200)
})
