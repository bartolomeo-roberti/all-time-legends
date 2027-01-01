// Tests for the pace-fix parser and applier: malformed entries, the pure attribute change, unknown ids and idempotence.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyPace, parsePaceFile } from './pacefix.ts'
import type { Doc } from './almanac.ts'

const person = (id: string): Doc => ({
  id,
  name: 'Test Player',
  player: {
    stature: 175,
    attributes: {
      physical: { pace: 213, acceleration: 194, agility: 156, balance: 175, elevation: 137 },
      mental: { vision: 118 },
    },
  },
})

test('parsePaceFile accepts any of the three values with a why', () => {
  const parsed = parsePaceFile(JSON.stringify({
    a: { pace: 250, why: 'faster' },
    b: { acceleration: 7, elevation: 99, why: 'slower' },
  }))
  assert.deepEqual(parsed, {
    a: { pace: 250, why: 'faster' },
    b: { acceleration: 7, elevation: 99, why: 'slower' },
  })
})

test('parsePaceFile malformed entries throw with the id in the message', () => {
  const cases: [string, Record<string, unknown>][] = [
    ['value off the grid', { pace: 251, why: 'too fast' }],
    ['unknown key', { pace: 250, why: 'ok', height: 190 }],
    ['no value', { why: 'nothing' }],
    ['empty why', { pace: 250, why: '' }],
  ]
  for (const [label, entry] of cases) {
    assert.throws(
      () => parsePaceFile(JSON.stringify({ 'bad-id': entry })),
      (error: unknown) => error instanceof Error && error.message.includes('bad-id'),
      label,
    )
  }
})

test('applyPace changes only the named values and leaves the input untouched', () => {
  const source = person('a')
  const before = JSON.stringify(source)
  const { changed, unknown } = applyPace(new Map([['a', source]]), {
    a: { pace: 250, acceleration: 213, elevation: 99, why: 'corrected' },
  })
  assert.deepEqual(unknown, [])
  assert.equal(JSON.stringify(source), before)
  const doc = changed.get('a')!
  assert.notEqual(doc, source)
  assert.equal(doc.player.attributes.physical.pace, 250)
  assert.equal(doc.player.attributes.physical.acceleration, 213)
  assert.equal(doc.player.attributes.physical.elevation, 99)
  assert.equal(doc.player.attributes.physical.agility, 156)
  assert.equal(doc.player.attributes.physical.balance, 175)
  assert.deepEqual(doc.player.attributes.mental, source.player.attributes.mental)
  assert.equal(doc.player.stature, 175)
  const expected = structuredClone(source)
  expected.player.attributes.physical.pace = 250
  expected.player.attributes.physical.acceleration = 213
  expected.player.attributes.physical.elevation = 99
  assert.deepEqual(doc, expected)
})

test('applyPace reports ids with no person or no player as unknown', () => {
  const people = new Map<string, Doc>([
    ['ok', person('ok')],
    ['no-player', { id: 'no-player', name: 'Coach' }],
  ])
  const { changed, unknown } = applyPace(people, {
    ok: { pace: 250, why: 'corrected' },
    missing: { pace: 250, why: 'corrected' },
    'no-player': { acceleration: 250, why: 'corrected' },
  })
  assert.deepEqual([...changed.keys()], ['ok'])
  assert.deepEqual(unknown, ['missing', 'no-player'])
})

test('applyPace gives no change for already corrected people', () => {
  const fix = { a: { pace: 250, acceleration: 250, why: 'corrected' } }
  const first = applyPace(new Map([['a', person('a')]]), fix)
  assert.deepEqual([...first.changed.keys()], ['a'])
  const second = applyPace(new Map([['a', first.changed.get('a')!]]), fix)
  assert.equal(second.changed.size, 0)
  assert.deepEqual(second.unknown, [])
})
