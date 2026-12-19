// Speech recognition may switch scripts or lose spacing while a line is sung.
// These spellings are only for comparison. The reader always shows the source.
const consonants = {
  क:'k', ख:'k', ग:'g', घ:'g', ङ:'n', च:'c', छ:'c', ज:'j', झ:'j', ञ:'n',
  ट:'t', ठ:'t', ड:'d', ढ:'d', ण:'n', त:'t', थ:'t', द:'d', ध:'d', न:'n',
  प:'p', फ:'p', ब:'b', भ:'b', म:'m', य:'y', र:'r', ल:'l', व:'v',
  श:'s', ष:'s', स:'s', ह:'h',
}
const signs = {
  '्':'', 'ा':'a', 'ि':'i', 'ी':'i', 'ु':'u', 'ू':'u',
  'ृ':'ri', 'ॄ':'ri', 'े':'e', 'ै':'ai', 'ो':'o', 'ौ':'au',
}
const vowels = {
  अ:'a', आ:'a', इ:'i', ई:'i', उ:'u', ऊ:'u', ए:'e', ऐ:'ai',
  ओ:'o', औ:'au', ऋ:'ri', 'ं':'m', 'ँ':'m', 'ः':'h', 'ॐ':'om',
}

function sounds(text) {
  // Corresponding Sanskrit letters share offsets in the two Unicode blocks.
  const input = text.toLowerCase().normalize('NFC')
    .replace(/[\u0980-\u09ff]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x80))
    .replace(/[\u093c\u200c\u200d]/g, '')
    .replace(/[ṛṝ]/g, 'ri')
  let result = ''
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (consonants[c]) {
      result += consonants[c]
      result += input[i + 1] in signs ? signs[input[++i]] : 'a'
    } else {
      result += vowels[c] ?? c
    }
  }
  return result.normalize('NFD').replace(/[^a-z]/g, '')
    .replace(/([bcdgjkpst])h+/g, '$1').replace(/[wv]/g, 'b')
    .replace(/m(?=[kgtds])/g, 'n').replace(/(.)\1+/g, '$1')
}

const compiled = new WeakMap()
function references(lines) {
  if (compiled.has(lines)) return compiled.get(lines)
  const rows = lines.map(({sa, roman, aliases = []}) => {
    const variants = new Set()
    for (const text of [sa, roman, ...aliases]) {
      if (!text) continue
      const key = sounds(text).replace(/^om/, '')
      if (key.length >= 5) variants.add(key)
      // Browser recognition can start a new utterance mid-line after a pause.
      const words = text.trim().split(/\s+/)
      for (let i = 1; i < words.length; i++) {
        const tail = sounds(words.slice(i).join(' '))
        if (tail.length >= 7) variants.add(tail)
      }
    }
    return [...variants]
  })
  compiled.set(lines, rows)
  return rows
}

function similarity(heard, target) {
  if (heard.endsWith(target)) return 1
  // Edit distance with a free start in the transcript, but a fixed end.
  // This lets a newer partial line overtake an earlier complete line.
  const n = heard.length
  const row = new Uint16Array(n + 1)
  let best = 0
  for (let i = 1; i <= target.length; i++) {
    let diagonal = row[0]
    row[0] = i
    for (let j = 1; j <= n; j++) {
      const above = row[j]
      row[j] = Math.min(above + 1, row[j - 1] + 1,
        diagonal + Number(heard[j - 1] !== target[i - 1]))
      diagonal = above
    }
    if (i < 5 || (i < 7 && row[n] > 0)) continue
    const coverage = i / target.length
    best = Math.max(best, 1 - row[n] / i - 0.10 * (1 - coverage))
  }
  return best
}

/** Match only the latest utterance. An uncertain result never moves the cursor. */
export function matchLine(transcript, lines, current = -1) {
  const heard = sounds((transcript || '').slice(-180)).slice(-44)
  if (heard.length < 5 || !lines?.length) return {index:-1, score:0}
  let index = -1, score = 0, runnerUp = 0
  references(lines).forEach((variants, i) => {
    let best = 0
    for (const target of variants) {
      best = Math.max(best, similarity(heard, target))
      if (best === 1) break
    }
    if (best > score) {
      runnerUp = score
      score = best
      index = i
    } else {
      runnerUp = Math.max(runnerUp, best)
    }
  })
  const expected = index === current || index === current + 1
  if (score < (expected ? 0.74 : 0.80) || score - runnerUp < 0.04) index = -1
  return {index, score:Math.round(score * 100) / 100}
}
