// Tests for the pure evidence-rating helpers: the proposal checks, the star-to-file mapping, and the canonical profile
// vector. No network, no almanac folder: every doc is fabricated here.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MIDPOINTS } from './almanac.ts'
import { CATEGORY_GROUPS } from './dna.ts'
import { identicalIds, outfieldKeepingValue, toRatings, validateProposal, vectorKey } from './evidence-rating.ts'

type Grouped = Record<string, Record<string, number>>

/** A valid profile: half-steps, no flat technical/physical/mental/tactical, keepers' technical ≤ 3, outfield keeping 0.5. */
function goodStars(role = 'defender'): Grouped {
  const keeper = role === 'goalkeeper'
  const out: Grouped = {}
  for (const [c, keys] of Object.entries(CATEGORY_GROUPS)) {
    out[c] = {}
    if (c === 'goalkeeping' && !keeper) {
      for (const a of keys) out[c][a] = 0.5
      continue
    }
    const base = c === 'goalkeeping' ? 5 : keeper && c === 'technical' ? 1 : 4
    keys.forEach((a, i) => { out[c][a] = i === 0 ? base + 0.5 : base })
  }
  return out
}

function setAttr(stars: Grouped, attr: string, value: number): void {
  const category = Object.keys(CATEGORY_GROUPS).find((c) => CATEGORY_GROUPS[c].includes(attr))
  assert.ok(category, `unknown attribute ${attr}`)
  stars[category!][attr] = value
}

test('validateProposal accepts a good outfield profile and a good goalkeeper profile', () => {
  assert.deepEqual(validateProposal(goodStars('defender'), goodStars('defender'), 'defender'), [])
  assert.deepEqual(validateProposal(goodStars('goalkeeper'), goodStars('goalkeeper'), 'goalkeeper'), [])
})

test('validateProposal rejects values off the 0.5–7 half-step grid', () => {
  for (const value of [4.3, 7.5, 0.0]) {
    const proposed = goodStars()
    setAttr(proposed, 'ballControl', value)
    const problems = validateProposal(goodStars(), proposed, 'defender')
    assert.ok(problems.some((p) => p.includes('grid')), `expected a grid problem for ${value}, got ${JSON.stringify(problems)}`)
  }
})

test('validateProposal rejects a missing attribute', () => {
  const proposed = goodStars()
  delete proposed.physical.pace
  const problems = validateProposal(goodStars(), proposed, 'defender')
  assert.ok(problems.some((p) => p.includes('missing') && p.includes('pace')), JSON.stringify(problems))
})

test('validateProposal rejects an extra attribute', () => {
  const proposed = goodStars()
  proposed.technical.extraSkill = 4
  const problems = validateProposal(goodStars(), proposed, 'defender')
  assert.ok(problems.some((p) => p.includes('unexpected') && p.includes('extraSkill')), JSON.stringify(problems))
})

test('validateProposal accepts an outfielder whose goalkeeping is between 0.5 and 1.5', () => {
  for (const value of [1.0, 1.5]) {
    const proposed = goodStars()
    setAttr(proposed, 'reflexes', value)
    assert.deepEqual(validateProposal(goodStars(), proposed, 'defender'), [], `expected ${value} to pass`)
  }
})

test('validateProposal rejects an outfielder whose goalkeeping is outside 0.5–1.5', () => {
  for (const value of [2.0, 3.0]) {
    const proposed = goodStars()
    setAttr(proposed, 'reflexes', value)
    const problems = validateProposal(goodStars(), proposed, 'defender')
    assert.ok(problems.some((p) => p.includes('goalkeeping')), `expected a goalkeeping problem for ${value}, got ${JSON.stringify(problems)}`)
  }
})

test('outfieldKeepingValue is deterministic', () => {
  for (const [id, attr] of [['a', 'reflexes'], ['b', 'handling'], ['c', 'penaltySaving']]) {
    assert.equal(outfieldKeepingValue(id, attr), outfieldKeepingValue(id, attr))
  }
})

test('outfieldKeepingValue draws 7/23/42 near 60/25/15 percent over 10,000 pairs', () => {
  const n = 10_000
  const counts = new Map<number, number>([[7, 0], [23, 0], [42, 0]])
  for (let i = 0; i < n; i++) {
    const value = outfieldKeepingValue(`player-${i}`, `attr-${i}`)
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  const share = (value: number) => (counts.get(value)! / n) * 100
  assert.ok(Math.abs(share(7) - 60) <= 3, `7 is ${share(7).toFixed(2)}%`)
  assert.ok(Math.abs(share(23) - 25) <= 3, `23 is ${share(23).toFixed(2)}%`)
  assert.ok(Math.abs(share(42) - 15) <= 3, `42 is ${share(42).toFixed(2)}%`)
})

test('outfieldKeepingValue only returns 7, 23 or 42', () => {
  for (let i = 0; i < 1000; i++) {
    assert.ok([7, 23, 42].includes(outfieldKeepingValue(`id-${i}`, `attr-${i}`)))
  }
})

test('validateProposal rejects a goalkeeper with a technical attribute over 3.0', () => {
  const proposed = goodStars('goalkeeper')
  proposed.technical.ballControl = 3.5
  const problems = validateProposal(goodStars('goalkeeper'), proposed, 'goalkeeper')
  assert.ok(problems.some((p) => p.includes('technical')), JSON.stringify(problems))
})

test('validateProposal rejects a flat category', () => {
  const proposed = goodStars()
  for (const a of CATEGORY_GROUPS.technical) proposed.technical[a] = 4
  const problems = validateProposal(goodStars(), proposed, 'defender')
  assert.ok(problems.some((p) => p.includes('all ten technical')), JSON.stringify(problems))
})

const all = (value: number): Grouped => Object.fromEntries(
  Object.entries(CATEGORY_GROUPS).map(([c, keys]) => [c, Object.fromEntries(keys.map((a) => [a, value]))]),
)

test('toRatings maps 0.5 to 7 and 7 to 250 and only ever writes the 14 file values', () => {
  assert.equal(toRatings(all(0.5)).technical.ballControl, 7)
  assert.equal(toRatings(all(7)).goalkeeping.reflexes, 250)
  const seen = new Set<number>()
  for (let star = 0.5; star <= 7; star += 0.5) {
    const ratings = toRatings(all(star))
    assert.deepEqual(Object.keys(ratings), Object.keys(CATEGORY_GROUPS))
    for (const c of Object.keys(CATEGORY_GROUPS)) {
      assert.deepEqual(Object.keys(ratings[c]), CATEGORY_GROUPS[c])
      for (const a of CATEGORY_GROUPS[c]) {
        const value = ratings[c][a]
        assert.ok(MIDPOINTS.includes(value), `${a}=${value} at ${star}★ is not a file value`)
        seen.add(value)
      }
    }
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), [...MIDPOINTS])
})

const doc = (attributes: Grouped) => ({ player: { attributes } })

test('vectorKey and identicalIds find players who share a profile', () => {
  const a = doc(toRatings(all(3)))
  const b = doc(toRatings(all(3)))
  const c = doc(toRatings(all(4)))
  const almanac = { manifest: {}, people: new Map([['b', b], ['a', a], ['c', c]]), clubs: new Map() } as never
  assert.equal(vectorKey(a), vectorKey(b))
  assert.notEqual(vectorKey(a), vectorKey(c))
  assert.equal(vectorKey(a).split(',').length, 60)
  assert.deepEqual(identicalIds(almanac), ['a', 'b'])
})
