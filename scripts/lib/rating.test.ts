// Tests for the pure rating helpers: the answer as the format's ratings, and the seeded draw that sets an outfielder's
// ten goalkeeping attributes. No network, no almanac folder: every answer is fabricated here.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CATEGORY_GROUPS } from './dna.ts'
import { outfieldKeepingValue } from './evidence-rating.ts'
import { ratingsOf } from './rating.ts'

type Doc = Record<string, number>

/** A full answer: every attribute on a half-step, no category flat, a keeper's technical attributes at most 3. */
function answer(role = 'defender'): Doc {
  const keeper = role === 'goalkeeper'
  const out: Doc = { statureScore: 5 }
  for (const [c, keys] of Object.entries(CATEGORY_GROUPS)) {
    keys.forEach((a, i) => {
      if (c === 'goalkeeping') out[a] = keeper ? 5 + (i % 3) * 0.5 : 0.5
      else if (keeper && c === 'technical') out[a] = i === 0 ? 1.5 : 1
      else out[a] = i === 0 ? 4.5 : 4
    })
  }
  return out
}

test("an outfield player's ten goalkeeping values are the seeded draw, not all equal across many ids", () => {
  const seen = new Set<number>()
  for (let i = 0; i < 50; i++) {
    const id = `player-${i}`
    for (const a of CATEGORY_GROUPS.goalkeeping) {
      const value = ratingsOf(answer(), false, id).attributes.goalkeeping[a]
      assert.ok([7, 23, 42].includes(value), `${id}/${a}: ${value} is not 7, 23 or 42`)
      seen.add(value)
    }
  }
  assert.ok(seen.size > 1, `every goalkeeping value drawn was ${[...seen][0]}`)
})

test('the seeded draw is deterministic per id and matches outfieldKeepingValue', () => {
  const id = 'a-player'
  const first = ratingsOf(answer(), false, id).attributes.goalkeeping
  const second = ratingsOf(answer(), false, id).attributes.goalkeeping
  assert.deepEqual(first, second)
  for (const a of CATEGORY_GROUPS.goalkeeping) assert.equal(first[a], outfieldKeepingValue(id, a))
})

test('an outfield player with no id keeps the flat 0.5 behaviour', () => {
  const keeping = ratingsOf(answer(), false).attributes.goalkeeping
  for (const a of CATEGORY_GROUPS.goalkeeping) assert.equal(keeping[a], 7)
})

test('a goalkeeper is unchanged by the seeded draw', () => {
  const keeper = answer('goalkeeper')
  assert.deepEqual(ratingsOf(keeper, true, 'some-id'), ratingsOf(keeper, true))
})
