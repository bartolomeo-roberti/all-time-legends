// Rules every person file of the almanac keeps.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readAlmanac } from './almanac.ts'

test('no player has two national-team rows for the same team, squad and years', () => {
  const twice: string[] = []
  for (const [id, doc] of readAlmanac().people) {
    const seen = new Set<string>()
    for (const r of doc.player?.nationalTeam ?? []) {
      const key = [r.team ?? r.teamName, r.squad ?? '', r.from, r.to].join(' ')
      if (seen.has(key)) twice.push(`${id}: ${key}`)
      seen.add(key)
    }
  }
  assert.deepEqual(twice, [])
})
