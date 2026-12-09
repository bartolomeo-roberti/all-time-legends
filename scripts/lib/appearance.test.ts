// Tests for the pure appearance helpers: the look checks, the scope of a run, the per-player input and the writer that
// sets a proposal. No network, no almanac folder: every doc is fabricated here.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyLook, buildLookInput, isGuess, lookScope, pruneLook, validateLook } from './appearance.ts'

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

test('isGuess recognises a reason that admits there was no evidence', () => {
  const guesses = [
    'No reliable visual evidence available.',
    'No specific description in the sources.',
    'No photographic information.',
    'No image-based data.',
    'The sources do not describe his hair.',
    'Details are unavailable.',
    'The evidence is insufficient.',
    'Cannot tell from the sources.',
    "Can't tell from the sources.",
    'Retaining the current value.',
    'Keeping the current value.',
    'A neutral default.',
    'Assuming the usual look.',
    'A typical style for the region.',
    'Likely short.',
    'Probably clean-shaven.',
    'The most common style.',
    'Unable to verify.',
    'Without evidence.',
    'Without photographic evidence.',
    'A standard for the era.',
    'A baseline guess.',
    'The source suggests short hair.',
    'There is no evidence of a beard.',
    'absent contradicting evidence',
  ]
  for (const reason of guesses) assert.equal(isGuess(reason), true, reason)
})

test('isGuess is false for a reason that cites a photo or a dated description', () => {
  const evidence = [
    'A 1981 match photograph shows short dark hair.',
    'The dated description from 1985 says he was clean-shaven.',
    'Photos from the period show short, dark hair.',
    'The 1980 squad photo shows him with a full beard.',
    'He is described in a 1974 article as having black hair.',
    'Photographs from 1980-1981 show him as a fair-skinned man, consistent with light skin.',
    '',
  ]
  for (const reason of evidence) assert.equal(isGuess(reason), false, reason)
})

const guessWhy = (over: Look = {}): Look => ({
  skinTone: 'No reliable visual evidence; default light.',
  hairColour: 'No visual evidence; default dark-brown.',
  hairStyle: 'No specific description; default crop.',
  beardStyle: 'No photographic evidence; default none.',
  ...over,
})

test('pruneLook removes a guessed hair style and darkens a guessed light skin, keeping the hair colour', () => {
  const stored = {
    height: 183, build: 'stocky', features: 'a scar',
    skinTone: 'light', hairColour: 'dark-brown', hairStyle: 'crop', beardStyle: 'none',
  }
  const proposal = {
    before: {},
    look: { skinTone: 'light', hairColour: 'dark-brown', hairStyle: 'crop', beardStyle: 'none' },
    why: guessWhy(),
  }
  const next = pruneLook(stored, proposal, 'GHA')
  assert.deepEqual(next, {
    height: 183, build: 'stocky', features: 'a scar',
    skinTone: 'dark', hairColour: 'dark-brown', beardStyle: 'none',
  })
  assert.equal(stored.hairColour, 'dark-brown', 'the stored appearance is not mutated')
})

test('pruneLook keeps a guessed hair colour', () => {
  const stored = { hairColour: 'blond' }
  const proposal = {
    before: {},
    look: { hairColour: 'blond' },
    why: { hairColour: 'No visual evidence; default blond.' },
  }
  assert.equal(pruneLook(stored, proposal, 'GHA'), null)
})

test('pruneLook keeps a guessed clean-shaven beard', () => {
  const stored = { beardStyle: 'none' }
  const proposal = {
    before: {},
    look: { beardStyle: 'none' },
    why: { beardStyle: 'No photographic evidence; default none.' },
  }
  assert.equal(pruneLook(stored, proposal, 'ITA'), null)
})

test('pruneLook removes a guessed beard that is not none and takes its colour', () => {
  const stored = { beardStyle: 'full', beardColour: 'black' }
  const proposal = {
    before: {},
    look: { beardStyle: 'full', beardColour: 'black' },
    why: { beardStyle: 'No photographic evidence; default full.' },
  }
  assert.deepEqual(pruneLook(stored, proposal, 'ITA'), {})
})

test('pruneLook leaves a field whose before value was already set', () => {
  const stored = { skinTone: 'light', hairColour: 'black', hairStyle: 'crop', beardStyle: 'none' }
  const proposal = {
    before: { skinTone: 'dark', hairColour: 'black', hairStyle: 'crop', beardStyle: 'none' },
    look: { skinTone: 'light', hairColour: 'black', hairStyle: 'crop', beardStyle: 'none' },
    why: guessWhy(),
  }
  assert.equal(pruneLook(stored, proposal, 'GHA'), null)
})

test('pruneLook leaves a field the stored look has moved since the proposal', () => {
  const stored = { hairColour: 'brown', hairStyle: 'long', beardStyle: 'full' }
  const proposal = {
    before: {},
    look: { hairColour: 'dark-brown', hairStyle: 'crop', beardStyle: 'none' },
    why: guessWhy(),
  }
  assert.equal(pruneLook(stored, proposal, 'GHA'), null)
})

test('pruneLook leaves a field whose reason cites evidence', () => {
  const stored = { hairColour: 'brown', hairStyle: 'crop', beardStyle: 'none' }
  const proposal = {
    before: {},
    look: { hairColour: 'brown', hairStyle: 'crop', beardStyle: 'none' },
    why: {
      hairColour: 'A 1985 photo shows brown hair.',
      hairStyle: 'The dated description from 1985 says short hair.',
      beardStyle: 'The 1985 photo shows him clean-shaven.',
    },
  }
  assert.equal(pruneLook(stored, proposal, 'ITA'), null)
})

test('pruneLook darkens a guessed light skin only for sub-Saharan players', () => {
  for (const [skin, nationality] of [['very-light', 'ZAF'], ['light', 'RSA'], ['medium', 'NGA']] as const) {
    const stored = { skinTone: skin }
    const proposal = { before: {}, look: { skinTone: skin }, why: { skinTone: 'Typical for the region.' } }
    assert.deepEqual(pruneLook(stored, proposal, nationality), { skinTone: 'dark' }, `${nationality} ${skin}`)
  }
  const stored = { skinTone: 'light' }
  const proposal = { before: {}, look: { skinTone: 'light' }, why: { skinTone: 'Typical for the region.' } }
  assert.equal(pruneLook(stored, proposal, 'ITA'), null)
  assert.equal(pruneLook(stored, { ...proposal, before: { skinTone: 'light' } }, 'NGA'), null)
  assert.equal(pruneLook({ skinTone: 'dark' }, { ...proposal, look: { skinTone: 'dark' } }, 'NGA'), null)
})

test('pruneLook keeps the beard colour when the beard style stays', () => {
  const stored = { beardStyle: 'full', beardColour: 'black' }
  const proposal = {
    before: { beardStyle: 'full' },
    look: { beardStyle: 'full', beardColour: 'black' },
    why: { beardColour: 'No evidence; default black.' },
  }
  assert.equal(pruneLook(stored, proposal, 'ITA'), null)
})
