// Tests for the pure appearance helpers: the look checks, the scope of a run, the per-player input and the writer that
// sets a proposal. No network, no almanac folder: every doc is fabricated here.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyLook, buildLookInput, lookScope, validateLook } from './appearance.ts'

type Look = Record<string, string>

const good = (): Look => ({ skinTone: 'light', hairColour: 'brown', hairStyle: 'crop', beardStyle: 'stubble', beardColour: 'dark-brown' })

test('validateLook accepts a good look, with or without a beard colour, and a clean-shaven one', () => {
  assert.deepEqual(validateLook(good()), [])
  const noBeardColour = good()
  delete noBeardColour.beardColour
  assert.deepEqual(validateLook(noBeardColour), [])
  assert.deepEqual(validateLook({ skinTone: 'light', hairColour: 'brown', hairStyle: 'crop', beardStyle: 'none' }), [])
})

test('validateLook rejects a value outside its list', () => {
  const cases: [string, string][] = [
    ['skinTone', 'olive'], ['hairColour', 'ginger'], ['hairStyle', 'mohawk'], ['beardStyle', 'chin-strap'], ['beardColour', 'purple'],
  ]
  for (const [field, value] of cases) {
    const problems = validateLook({ ...good(), [field]: value })
    assert.ok(problems.some((p) => p.includes(field)), `${field}=${value}: ${JSON.stringify(problems)}`)
  }
})

test('validateLook requires skinTone, hairColour, hairStyle and beardStyle', () => {
  for (const field of ['skinTone', 'hairColour', 'hairStyle', 'beardStyle']) {
    const look = good()
    delete look[field]
    const problems = validateLook(look)
    assert.ok(problems.some((p) => p.includes(`${field} is required`)), `${field}: ${JSON.stringify(problems)}`)
  }
})

test('validateLook rejects a beard colour for a look with no beard', () => {
  const problems = validateLook({ skinTone: 'light', hairColour: 'brown', hairStyle: 'crop', beardStyle: 'none', beardColour: 'brown' })
  assert.ok(problems.some((p) => p.includes('beardColour') && p.includes('no beard')), JSON.stringify(problems))
})

test('validateLook rejects keys that are not part of the look', () => {
  const problems = validateLook({ ...good(), height: '183' })
  assert.ok(problems.some((p) => p.includes('unexpected key') && p.includes('height')), JSON.stringify(problems))
})

function almanacOf(people: Record<string, unknown>): never {
  return { manifest: {}, people: new Map(Object.entries(people)), clubs: new Map() } as never
}

test('lookScope check finds medium skin or blond hair among players only, sorted', () => {
  const almanac = almanacOf({
    b: { player: {}, appearance: { skinTone: 'medium' } },
    a: { player: {}, appearance: { hairColour: 'blond' } },
    c: { player: {}, appearance: { skinTone: 'light', hairColour: 'brown', hairStyle: 'crop', beardStyle: 'none' } },
    d: { coach: {}, appearance: { skinTone: 'medium', hairColour: 'blond' } },
  })
  assert.deepEqual(lookScope(almanac, 'check'), ['a', 'b'])
})

test('lookScope missing finds players missing any required field and leaves out non-players', () => {
  const almanac = almanacOf({
    a: { player: {}, appearance: { skinTone: 'light', hairColour: 'brown', hairStyle: 'crop', beardStyle: 'none' } },
    b: { player: {}, appearance: { skinTone: 'light', hairColour: 'brown', hairStyle: 'crop' } },
    c: { player: {}, appearance: {} },
    d: { coach: {}, appearance: {} },
    e: { player: {} },
  })
  assert.deepEqual(lookScope(almanac, 'missing'), ['b', 'c', 'e'])
})

test('buildLookInput carries identity, prime and only the look fields the file holds', () => {
  const doc = {
    name: { full: 'X Y' }, born: '1970', nationality: 'ITA',
    appearance: { height: 180, skinTone: 'light', hairColour: 'blond', features: 'tall and lean' },
    player: { role: 'forward', primeYear: 1995 },
  }
  const input = buildLookInput('x', doc)
  assert.equal(input.id, 'x')
  assert.equal(input.name, 'X Y')
  assert.equal(input.primeYear, 1995)
  assert.deepEqual(input.currentLook, { skinTone: 'light', hairColour: 'blond' })
  assert.equal(input.features, 'tall and lean')
})

test('applyLook sets the look and leaves height, build, features and other keys alone', () => {
  const doc = {
    appearance: {
      height: 183, build: 'stocky', features: 'a scar', extra: 'keep',
      skinTone: 'medium', hairColour: 'blond', hairStyle: 'crop', beardStyle: 'full', beardColour: 'black',
    },
  }
  const next = applyLook(doc, { skinTone: 'light', hairColour: 'dark-brown', hairStyle: 'long', beardStyle: 'none' })
  assert.equal(next.appearance.height, 183)
  assert.equal(next.appearance.build, 'stocky')
  assert.equal(next.appearance.features, 'a scar')
  assert.equal(next.appearance.extra, 'keep')
  assert.equal(next.appearance.skinTone, 'light')
  assert.equal(next.appearance.hairColour, 'dark-brown')
  assert.equal(next.appearance.hairStyle, 'long')
  assert.equal(next.appearance.beardStyle, 'none')
  assert.equal('beardColour' in next.appearance, false)
  assert.equal(doc.appearance.beardStyle, 'full', 'the original doc is not mutated')
})

test('applyLook keeps the beard colour with a beard and drops it when there is none', () => {
  const doc = { appearance: { skinTone: 'medium', hairColour: 'blond', hairStyle: 'crop', beardStyle: 'none' } }
  const withBeard = applyLook(doc, { skinTone: 'light', hairColour: 'brown', hairStyle: 'crop', beardStyle: 'full', beardColour: 'red' })
  assert.equal(withBeard.appearance.beardColour, 'red')
  const without = applyLook(withBeard, { skinTone: 'light', hairColour: 'brown', hairStyle: 'crop', beardStyle: 'none', beardColour: 'red' })
  assert.equal('beardColour' in without.appearance, false)
})
