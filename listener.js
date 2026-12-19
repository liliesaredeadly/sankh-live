// The selected engine owns one session. Every callback is scoped to its
// session, so a late permission grant or network reply cannot resume a pause.
const noop = () => {}
const rate = 16000
const seconds = 3

// Average the input samples in each output interval. Using a full clip keeps
// the sample boundaries aligned even at fractional ratios such as 44100/16000.
function wavClip(input) {
  const count = rate * seconds
  const ratio = input.length / count
  const wav = new DataView(new ArrayBuffer(44 + count * 2))
  const tag = (pos, name) => {
    for (let i = 0; i < name.length; i++) wav.setUint8(pos + i, name.charCodeAt(i))
  }
  tag(0, 'RIFF')
  wav.setUint32(4, wav.byteLength - 8, true)
  tag(8, 'WAVEfmt ')
  wav.setUint32(16, 16, true)
  wav.setUint16(20, 1, true) // PCM
  wav.setUint16(22, 1, true) // mono
  wav.setUint32(24, rate, true)
  wav.setUint32(28, rate * 2, true)
  wav.setUint16(32, 2, true)
  wav.setUint16(34, 16, true)
  tag(36, 'data')
  wav.setUint32(40, count * 2, true)
  let energy = 0
  let activeFrames = 0
  const frame = rate / 50 // 20 ms
  for (let i = 0; i < count; i++) {
    const begin = Math.floor(i * ratio)
    const end = Math.max(begin + 1, Math.floor((i + 1) * ratio))
    let sum = 0
    for (let k = begin; k < end; k++) sum += input[k]
    const value = Math.min(1, Math.max(-1, sum / (end - begin)))
    wav.setInt16(44 + 2 * i, Math.round(value * (value < 0 ? 32768 : 32767)), true)
    energy += value * value
    if ((i + 1) % frame === 0) {
      if (energy > frame * 0.003 ** 2) activeFrames++
      energy = 0
    }
  }
  // Ignore silence and very brief clicks. Require 100 ms above the floor.
  return activeFrames >= 5 ? new Blob([wav], {type:'audio/wav'}) : null
}

export class Listener {
  constructor({onTranscript = noop, onLevel = noop, onState = noop, onError = noop, onLine = noop, onNotice = noop} = {}) {
    this.emit = {onTranscript, onLevel, onState, onError, onLine, onNotice}
    this.session = null
  }

  async start(prayerId, engine = 'browser') {
    if (this.session) this.stop()
    const s = {prayerId, engine, misses:0}
    this.session = s
    this.emit.onState('starting')
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!navigator.mediaDevices?.getUserMedia) {
      return this.fail(s, 'Open the HTTPS link in your phone browser to use the microphone.')
    }
    if (engine !== 'gemini' && !Speech) {
      return this.fail(s, 'Speech recognition is unavailable here. Try Chrome or use manual controls.')
    }

    s.leave = () => { if (this.session === s) this.pause() }
    window.addEventListener('pagehide', s.leave)
    // Start the meter during the user gesture for browsers that gate Web Audio.
    try {
      const Audio = window.AudioContext || window.webkitAudioContext
      s.context = new Audio()
      s.context.resume().catch(noop)
    } catch { /* A missing level meter does not prevent recognition. */ }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {channelCount: 1, noiseSuppression: true, echoCancellation: true}
      })
      if (s !== this.session) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      s.stream = stream
      stream.getAudioTracks().forEach(track => {
        track.onended = () => this.fail(s, 'Microphone disconnected. Reconnect and start again.')
      })
      if (engine === 'gemini') {
        if (!s.context?.createScriptProcessor) {
          return this.fail(s, 'Audio clips are unavailable here. Try browser recognition or manual controls.')
        }
        this.record(s)
        this.emit.onState('listening')
      } else {
        this.meter(s)
        this.recognize(s, Speech)
      }
    } catch (error) {
      const denied = ['NotAllowedError', 'SecurityError'].includes(error.name)
      this.fail(s, denied ? 'Allow microphone access in your browser and try again.'
        : 'Could not start recording. Check your microphone or use the line controls.')
    }
  }

  meter(s) {
    if (!s.context) return
    try {
      const analyzer = s.context.createAnalyser()
      analyzer.fftSize = 1024
      const samples = new Float32Array(analyzer.fftSize)
      s.input = s.context.createMediaStreamSource(s.stream)
      s.input.connect(analyzer)
      const update = () => {
        if (s !== this.session) return
        analyzer.getFloatTimeDomainData(samples)
        let sum = 0
        for (const value of samples) sum += value * value
        this.emit.onLevel(Math.min(1, Math.sqrt(sum / samples.length) * 6))
        s.frame = requestAnimationFrame(update)
      }
      update()
    } catch { /* Keep listening even on devices without a usable analyzer. */ }
  }

  recognize(s, Speech) {
    const speech = new Speech()
    s.speech = speech
    speech.lang = 'hi-IN'
    speech.continuous = true
    speech.interimResults = true
    speech.onstart = () => {
      if (this.session === s) this.emit.onState('listening')
    }
    speech.onresult = event => {
      if (this.session !== s) return
      const latest = event.results[event.results.length - 1]?.[0]?.transcript?.trim()
      if (latest) this.emit.onTranscript(latest)
    }
    speech.onerror = event => {
      if (event.error === 'no-speech') return
      const reasons = {
        'network': 'Speech service offline. Check your connection or use manual controls.',
        'audio-capture': 'Microphone busy. Close other recording apps and try again.',
        'not-allowed': 'Allow microphone and speech recognition access, then try again.',
        'service-not-allowed': 'Speech recognition is blocked in this browser. Try Chrome.',
        'language-not-supported': 'Hindi recognition is unavailable here. Try another device.'
      }
      this.fail(s, reasons[event.error] || 'Speech recognition stopped. Tap the mic to try again.')
    }
    const begin = () => {
      if (this.session !== s) return
      s.started = Date.now()
      try { speech.start() }
      catch { this.fail(s, 'Speech recognition could not start. Tap the mic to retry.') }
    }
    // Mobile browsers may finish a recognition session after a short silence.
    speech.onend = () => {
      if (this.session !== s) return
      s.restarts = Date.now() - s.started < 750 ? (s.restarts || 0) + 1 : 0
      if (s.restarts >= 3) return this.fail(s, 'Speech recognition interrupted. Tap the mic to retry.')
      s.timer = setTimeout(begin, 220)
    }
    begin()
  }

  record(s) {
    const ctx = s.context
    s.input = ctx.createMediaStreamSource(s.stream)
    s.processor = ctx.createScriptProcessor(2048, 1, 1)
    const samples = new Float32Array(seconds * ctx.sampleRate)
    let offset = 0
    const watch = () => {
      clearTimeout(s.timer)
      s.timer = setTimeout(() => this.fail(s, 'Microphone interrupted. Tap the mic to restart.'), 6000)
    }
    s.processor.onaudioprocess = event => {
      if (s !== this.session) return
      watch()
      try {
        // The output stays silent. Never play the microphone back to the user.
        const block = event.inputBuffer.getChannelData(0)
        let sum = 0
        for (const sample of block) sum += sample * sample
        this.emit.onLevel(Math.min(1, Math.sqrt(sum / block.length) * 6))
        if (s !== this.session) return
        let pos = 0
        while (pos < block.length) {
          const n = Math.min(block.length - pos, samples.length - offset)
          samples.set(block.subarray(pos, pos + n), offset)
          pos += n
          offset += n
          if (offset === samples.length) {
            const clip = wavClip(samples)
            offset = 0
            if (clip) this.upload(s, clip)
          }
        }
      } catch { this.fail(s, 'Audio capture failed. Try browser recognition.') }
    }
    s.input.connect(s.processor)
    s.processor.connect(ctx.destination)
    watch()
  }

  async upload(s, clip) {
    // Keep only the newest waiting clip if the service falls behind.
    if (s.controller) { s.queued = clip; return }
    const controller = new AbortController()
    s.controller = controller
    const timer = setTimeout(() => controller.abort(), 13000)
    try {
      const audio = await new Promise((resolve,reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result.split(',')[1])
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(clip)
      })
      if (s !== this.session) return
      this.emit.onNotice('Listening · Matching audio…')
      const response = await fetch('/api/listen', {
        method:'POST', headers:{'Content-Type':'application/json'}, signal:controller.signal,
        body:JSON.stringify({audio, mimeType:clip.type, prayerId:s.prayerId})
      })
      if (s !== this.session) return
      if (!response.ok) {
        if (response.status >= 500 && ++s.misses < 3) {
          this.emit.onNotice('Missed a clip · Listening for the next line…')
          return
        }
        const reason = response.status === 429 ? 'Gemini is busy. Try browser recognition.'
          : response.status === 401 ? 'Sign in to use Gemini or try browser recognition.'
          : 'Gemini is unavailable. Try browser recognition or manual controls.'
        return this.fail(s, reason)
      }
      const {index} = await response.json()
      s.misses = 0
      if (s === this.session && Number.isInteger(index) && index >= 0 && index <= 3) {
        this.emit.onLine(index)
      } else if (s === this.session) {
        this.emit.onNotice('Listening · No clear match yet')
      }
    } catch {
      if (s !== this.session) return
      if (++s.misses < 3) return this.emit.onNotice('Connection interrupted · Trying the next clip…')
      this.fail(s, 'Audio could not be matched. Check your connection or try browser recognition.')
    } finally {
      clearTimeout(timer)
      s.controller = null
      if (this.session === s && s.queued) {
        const next = s.queued
        s.queued = null
        this.upload(s, next)
      }
    }
  }

  fail(s, message) {
    if (s !== this.session) return
    this.stop()
    this.emit.onError(message)
  }

  pause() { this.release('paused') }
  stop() { this.release('idle') }

  release(state) {
    const s = this.session
    this.session = null
    if (s) {
      window.removeEventListener('pagehide', s.leave)
      clearTimeout(s.timer)
      if (s.frame != null) cancelAnimationFrame(s.frame)
      s.controller?.abort()
      s.queued = null
      try { s.speech?.abort() } catch {}
      if (s.processor) {
        s.processor.onaudioprocess = null
        s.processor.disconnect()
      }
      s.stream?.getTracks().forEach(track => { track.onended = null; track.stop() })
      s.input?.disconnect()
      s.context?.close().catch(noop)
    }
    this.emit.onLevel(0)
    this.emit.onState(state)
  }
}
