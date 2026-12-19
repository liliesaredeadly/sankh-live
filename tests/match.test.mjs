import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchLine } from '../match.js'
import { prayers } from '../prayers.js'

const [ganesh, gayatri, tryambakam] = prayers.map(prayer => prayer.lines)

test('all source lines match in isolation, with aliases and as a rolling transcript', () => {
  for (const {lines} of prayers) {
    let transcript = ''
    lines.forEach((line, index) => {
      for (const text of [line.sa, line.roman, ...line.aliases]) {
        const result = matchLine(text, lines)
        assert.equal(result.index, index, text)
        assert.ok(result.score >= 0 && result.score <= 1)
      }
      transcript += ' ' + line.sa
      assert.equal(matchLine(transcript, lines, index - 1).index, index, transcript)
    })
  }
})

test('recovers from spelling variation, pauses, missing spaces and words split by recognition', () => {
  const cases = [
    [ganesh, 'वक्र तुंड महाकाय', 0],
    [ganesh, 'বক্রতুণ্ড মহাকায়', 0],
    [ganesh, 'Vakraa Tund Maahakaya!', 0],
    [ganesh, 'mahakaya', 0],
    [ganesh, 'suryakoti sama praba', 1],
    [ganesh, 'নির্বিঘ্নং কুরু মে দেব', 2],
    [ganesh, 'sarva karyeshu sarvada', 3],
    [gayatri, 'bhur bhuvah swaha', 0],
    [gayatri, 'tat savitur varenyam', 1],
    [gayatri, 'dhiyo yo nah prachodayat', 3],
    [tryambakam, 'om tryambakam yajamahe', 0],
    [tryambakam, 'sugandhim pushti vardhanam', 1],
  ]
  for (const [lines, text, index] of cases) {
    assert.equal(matchLine(text, lines).index, index, text)
  }
})

test('repetition and partial recognition do not advance without a new phrase', () => {
  assert.equal(matchLine('vakra tunda', ganesh).index, 0)
  assert.equal(matchLine('vakratunda mahakaya vakratunda mahakaya', ganesh, 0).index, 0)
  assert.equal(matchLine('vakratunda mahakaya su', ganesh, 0).index, 0)
  assert.equal(matchLine('vakratunda mahakaya surya koti', ganesh, 0).index, 1)
  assert.equal(matchLine('surya koti sama prabha nirvighnam', ganesh, 1).index, 2)
  assert.equal(matchLine('vakratunda mahakaya', ganesh, 3).index, 0)
})

test('unrelated or insufficient speech yields no match', () => {
  for (const {lines} of prayers) {
    for (const text of ['', 'ॐ', 'ওঁ', 'ओम', 'om', 'om om om', '!!! 42', 'testing the mic',
      'कृपया एक बार फिर से बोलिए', 'এটা কী বলছ', 'please charge my laptop']) {
      assert.equal(matchLine(text, lines, 0).index, -1, text)
    }
  }
  assert.equal(matchLine('vakratunda mahakaya', gayatri).index, -1)
  assert.equal(matchLine('chanting', []).index, -1)
})

test('shared openings need enough speech to disambiguate', () => {
  const lines = [{roman:'shared opening first'}, {roman:'shared opening second'}]
  assert.equal(matchLine('shared opening', lines).index, -1)
  assert.equal(matchLine('shared opening second', lines).index, 1)
})
