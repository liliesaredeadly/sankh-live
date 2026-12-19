import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {Listener} from '../listener.js'

function setup(t, sampleRate) {
  const requests = [], lines = [], errors = [], states = []
  const track = {stopped:false, stop() { this.stopped = true }}
  const stream = {getAudioTracks: () => [track], getTracks: () => [track]}
  const processor = {connect() {}, disconnect() {}}
  class AudioContext {
    sampleRate = sampleRate
    async resume() {}
    async close() {}
    createMediaStreamSource() { return {connect() {}, disconnect() {}} }
    createScriptProcessor() { return processor }
  }
  class FileReader {
    async readAsDataURL(clip) {
      this.result = 'data:audio/wav;base64,' + Buffer.from(await clip.arrayBuffer()).toString('base64')
      this.onload()
    }
  }
  const globals = {
    window:{AudioContext, addEventListener() {}, removeEventListener() {}},
    navigator:{mediaDevices:{getUserMedia:async () => stream}},
    FileReader,
    fetch:(url, options) => new Promise(resolve => requests.push({
      url, signal:options.signal, body:JSON.parse(options.body),
      reply:index => resolve({ok:true, json:async () => ({index})}),
      reject:status => resolve({ok:false, status})
    }))
  }
  const restore = []
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, {value, configurable:true})
    restore.push(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  const listener = new Listener({
    onLine:index => lines.push(index),
    onError:message => errors.push(message),
    onState:state => states.push(state)
  })
  t.after(() => {
    listener.stop()
    for (const reset of restore) reset()
  })
  async function feed(amplitude) {
    const clip = new Float32Array(sampleRate * 3).fill(amplitude)
    for (let i = 0; i < clip.length; i += 2048) {
      processor.onaudioprocess({inputBuffer:{getChannelData:() => clip.subarray(i, i + 2048)}})
    }
    await tick()
  }
  return {listener, requests, lines, errors, states, feed, track, processor}
}

test('one Gemini failure skips a clip, but repeated errors release the microphone', async t => {
  const {listener, feed, requests, lines, errors, track} = setup(t, 16000)
  await listener.start('vakratunda', 'gemini')
  await feed(.25)
  requests[0].reject(502)
  await tick()
  await feed(.2)
  requests[1].reply(1)
  await tick()
  assert.deepEqual(lines, [1])
  for (let i = 2; i <= 4; i++) {
    assert.deepEqual(errors, [])
    await feed(.2)
    requests[i].reject(504)
    await tick()
  }
  assert.equal(errors.length, 1)
  assert.equal(track.stopped, true)
})

test('quota errors release the microphone immediately', async t => {
  const {listener, feed, requests, errors, track} = setup(t, 16000)
  await listener.start('vakratunda', 'gemini')
  await feed(.23)
  requests[0].reject(429)
  await tick()
  assert.match(errors[0], /busy/)
  assert.equal(track.stopped, true)
})

for (const sampleRate of [16000, 44100, 48000]) {
  test('PCM WAV from ' + sampleRate + ' Hz, ignoring silence', async t => {
    const {listener, requests, errors, feed} = setup(t, sampleRate)
    await listener.start('test', 'gemini')
    await feed(0)
    await feed(0.0001)
    assert.equal(requests.length, 0)
    await feed(0.5)
    assert.deepEqual(errors, [])
    assert.equal(requests.length, 1)
    const {url, body} = requests[0]
    assert.equal(url, '/api/listen')
    assert.equal(body.prayerId, 'test')
    assert.equal(body.mimeType, 'audio/wav')
    const wav = Buffer.from(body.audio, 'base64')
    assert.equal(wav.length, 96044)
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wav.readUInt32LE(4), wav.length - 8)
    assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ')
    assert.equal(wav.readUInt16LE(20), 1)
    assert.equal(wav.readUInt16LE(22), 1)
    assert.equal(wav.readUInt32LE(24), 16000)
    assert.equal(wav.readUInt16LE(34), 16)
    assert.equal(wav.toString('ascii', 36, 40), 'data')
    assert.equal(wav.readUInt32LE(40), wav.length - 44)
    assert.equal(wav.readInt16LE(44), 16384)
    assert.equal(wav.readInt16LE(wav.length - 2), 16384)
    requests[0].reply(-1)
    await tick()
  })
}

test('Gemini keeps only the latest queued clip and ignores late results after pause', async t => {
  const {listener, feed, requests, lines, track, processor, states} = setup(t, 48000)
  await listener.start('test', 'gemini')
  await feed(0.5)
  await feed(0.25)
  await feed(-0.5)
  assert.equal(requests.length, 1)
  requests[0].reply(-1)
  await tick()
  assert.deepEqual(lines, [])
  assert.equal(requests.length, 2)
  assert.equal(Buffer.from(requests[1].body.audio, 'base64').readInt16LE(44), -16384)
  requests[1].reply(1)
  await tick()
  await feed(0.25)
  listener.pause()
  assert.equal(requests[2].signal.aborted, true)
  assert.equal(track.stopped, true)
  assert.equal(processor.onaudioprocess, null)
  assert.equal(states.at(-1), 'paused')
  requests[2].reply(3)
  await tick()
  assert.deepEqual(lines, [1])
})
