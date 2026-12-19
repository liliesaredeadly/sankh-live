import { prayers } from './prayers.js'
import { matchLine } from './match.js'
import { Listener } from './listener.js'

const $ = id => document.getElementById(id)
const params = new URLSearchParams(location.search)
let prayer = prayers.find(p => p.id === params.get('prayer')) || prayers[0]
let line = 0
let state = 'idle'
let engine = 'browser'
let engineChosen = false
let lastMatch = -1
let statusTimer
const number = n => String(n).padStart(2,'0')

// A ring of engraved petals surrounds the live level indicator.
const radial = (count, start, html) => Array.from({length:count}, (_, i) =>
  '<g transform="rotate(' + (start + i * 360 / count) + ')">' + html + '</g>').join('')
document.querySelector('.ornament').innerHTML =
  '<circle r="145" stroke-dasharray=".5 5.2"/><circle r="132"/><circle r="128"/>' +
  radial(24, 7.5, '<path d="M0-72Q-29-97 0-125Q29-97 0-72ZM0-91V-114"/><circle cy="-117" r="1.3"/>') +
  radial(12, 0, '<path d="M0-60C-38-88-10-102 0-139C10-102 38-88 0-60ZM0-77Q-13-89 0-112Q13-89 0-77Z"/><path class="seed" d="M0-154l3 8-3 5-3-5Z"/>') +
  '<circle r="72"/><circle r="67" stroke-dasharray="1 4"/><circle r="58"/>'

function element(tag, text, lang) {
  const el = document.createElement(tag)
  el.textContent = text
  if (lang) el.lang = lang
  return el
}

function showLine(index, label = 'Manual') {
  if (!prayer.lines[index]) return
  const changed = line !== index
  line = index
  const item = prayer.lines[index]
  $('counter').textContent = 'Line ' + number(index + 1) + ' / ' + number(prayer.lines.length)
  $('origin').textContent = label
  $('origin').classList.toggle('recognized', label.includes('Matched'))
  $('segments').replaceChildren(...prayer.lines.map((_,i) => {
    const span = document.createElement('span')
    if (i <= index) span.className = 'filled'
    return span
  }))
  for (const [i, button] of [...$('fullText').children].entries()) {
    button.setAttribute('aria-current', String(i === line))
    if (i === line && $('dialog').open && !$('fullText').hidden) button.scrollIntoView({block:'nearest'})
  }
  if (!changed && $('sanskrit').textContent === item.sa) return
  $('sanskrit').textContent = item.sa
  $('pronunciation').textContent = item.roman
  $('bengali').textContent = item.bn
  $('hindi').textContent = item.hi
  if (changed && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('cue').animate([{opacity:.35, transform:'translateY(6px)'}, {opacity:1,transform:'none'}], {duration:220})
  }
}

function choose(p) {
  if (prayer !== p) listener.stop()
  prayer = p
  $('query').value = p.title
  $('source').href = p.source
  $('source').title = p.sourceName
  $('fullText').replaceChildren(...p.lines.map((item,i) => {
    const row = document.createElement('button')
    row.append(element('small',number(i+1)), element('strong',item.sa,'sa'),
      element('em',item.roman,'sa-Latn'), element('span',item.bn,'bn'), element('span',item.hi,'hi'))
    row.onclick = () => { showLine(i); $('dialog').close() }
    return row
  }))
  showLine(0, 'Preview')
  closeList()
  $('query').blur()
}

let results = []
let active = 0
const fold = text => text.normalize('NFC').toLowerCase().replace(/[\s-]/gu,'')
function suggest(term = '') {
  results = prayers.filter(p => [p.title,p.deity,...p.aliases].some(name => fold(name).includes(fold(term))))
  const rows = results.map((p, i) => {
    const row = element('div', p.title)
    row.id = 'option-' + i
    row.setAttribute('role','option')
    row.onpointerdown = e => e.preventDefault()
    row.onclick = () => choose(p)
    return row
  })
  $('options').replaceChildren(...rows)
  if (!rows.length) $('options').append(element('p','No match. Try Gayatri, Ganesh or Shiva.'))
  $('options').hidden = false
  $('query').setAttribute('aria-expanded','true')
  highlight(0)
}
function highlight(i) {
  active = i
  for (const [j,row] of [...$('options').children].entries()) row.setAttribute('aria-selected',String(i === j))
  if (results.length) $('query').setAttribute('aria-activedescendant','option-' + i)
  else $('query').removeAttribute('aria-activedescendant')
}
function closeList() {
  $('options').hidden = true
  $('query').setAttribute('aria-expanded','false')
  $('query').removeAttribute('aria-activedescendant')
  $('query').value = prayer.title
}
$('query').onfocus = () => { $('query').select(); suggest() }
$('query').oninput = e => suggest(e.target.value)
$('query').onkeydown = e => {
  if (e.isComposing) return
  if (e.key === 'Escape') { closeList(); $('query').blur() }
  if (e.key === 'Enter' && results[active]) choose(results[active])
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if ($('options').hidden) suggest()
    if (results.length) highlight((active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
  }
}
$('dropdown').onpointerdown = e => e.preventDefault()
$('dropdown').onclick = () => {
  if ($('options').hidden) { $('query').focus(); suggest() }
  else { closeList(); $('query').blur() }
}
function commitSearch() {
  if ($('options').hidden) return
  if (results.length && $('query').value.trim() && $('query').value !== prayer.title) choose(results[active])
  else closeList()
}
$('query').onblur = commitSearch
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('.picker')) commitSearch()
})

function notice(message, duration = 0) {
  clearTimeout(statusTimer)
  $('status').textContent = message
  if (duration) statusTimer = setTimeout(() => {
    if (state === 'listening') $('status').textContent = 'Listening for a line…'
  },duration)
}
function didMatch(index) {
  if (state !== 'listening' || index < 0) return
  lastMatch = index
  showLine(index, 'Matched by ' + (engine === 'gemini' ? 'Gemini' : 'browser'))
  notice('Listening · Line ' + number(index+1) + ' matched', 3200)
}
const listener = new Listener({
  onLine: didMatch,
  onNotice(message) { notice(message, 3200) },
  onTranscript(text) {
    const match = matchLine(text, prayer.lines, lastMatch)
    if (match.index >= 0) didMatch(match.index)
    else notice('Heard “' + text.slice(-35) + '”',2600)
  },
  onLevel(level) {
    document.querySelector('.rosette').style.setProperty('--level',level.toFixed(2))
  },
  onState(next) {
    state = next
    document.body.dataset.state = state
    const [action,status,icon] = {
      idle:['Start listening','Ready when you are','mic'],
      starting:['Cancel','Allow microphone access…','stop'],
      listening:['Pause listening','Listening for a line…','pause'],
      paused:['Resume listening','Microphone paused','mic'],
    }[state]
    $('listen').setAttribute('aria-label',action)
    $('listen').querySelector('use').setAttribute('href','#' + icon)
    $('actionName').textContent = action
    $('finish').hidden = !['listening','paused'].includes(state)
    if (state === 'idle') {
      lastMatch = -1
      showLine(line,'Preview')
    }
    notice(status)
  },
  onError(message) { notice(message) },
})

function setEngine(value) {
  if (engine !== value && state !== 'idle') listener.stop()
  engine = value
  for (const id of ['browser','gemini']) $(id).setAttribute('aria-pressed', String(id === engine))
  $('privacy').textContent = engine === 'gemini' ? 'Sends 3-second audio clips to Gemini.'
    : 'Your browser’s speech service processes audio.'
}
for (const id of ['browser','gemini']) $(id).onclick = () => { engineChosen = true; setEngine(id) }
fetch('/api/status').then(res => res.json()).then(({gemini}) => {
  $('gemini').disabled = !gemini
  if (gemini && !engineChosen && state === 'idle') setEngine('gemini')
}).catch(() => { $('gemini').title = 'Gemini unavailable' })

function toggleMic() {
  if (state === 'listening') listener.pause()
  else if (state === 'starting') listener.stop()
  else {
    commitSearch()
    engineChosen = true
    listener.start(prayer.id,engine)
  }
}
$('listen').onclick = $('actionName').onclick = toggleMic
$('finish').onclick = () => listener.stop()
document.addEventListener('visibilitychange', () => {
  if (document.hidden && ['listening','starting'].includes(state)) listener.pause()
})

function step(offset) {
  const size = prayer.lines.length
  showLine((line + offset + size) % size)
}
$('forward').onclick = () => step(1)
$('back').onclick = () => step(-1)
document.addEventListener('keydown', e => {
  if ($('dialog').open || e.target === $('query') || e.altKey || e.ctrlKey || e.metaKey) return
  if (e.key === 'ArrowLeft') step(-1)
  if (e.key === 'ArrowRight') step(1)
  if (e.key === 'Escape') listener.stop()
})
function openDialog(guide) {
  $('heading').textContent = guide ? 'How to use SANKH' : prayer.title
  $('guide').hidden = !guide
  $('fullText').hidden = guide
  $('dialog').showModal()
  $('dialog').scrollTop = 0
  if (!guide) $('fullText').children[line].scrollIntoView({block:'nearest'})
}
$('help').onclick = () => openDialog(true)
$('all').onclick = () => openDialog(false)
$('dismiss').onclick = () => $('dialog').close()
$('dialog').onclick = e => { if (e.target === $('dialog')) $('dialog').close() }
$('screen').hidden = !document.fullscreenEnabled
$('screen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch { $('screen').hidden = true }
}
choose(prayer)
