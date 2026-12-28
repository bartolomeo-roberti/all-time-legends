// Rules every person file of the almanac keeps.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readAlmanac } from './almanac.ts'
import { CHARACTERISTICS, isCharacteristic } from './coachstyles.ts'
import { sameSeasonTwice } from './seasondupes.ts'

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

test('no player has one league season twice, under a calendar year and under a split season', () => {
  const { people, clubs } = readAlmanac()
  const twice = [...people].filter(([, doc]) => sameSeasonTwice(doc.player?.career ?? [], (r) => clubs.get(r.club)?.name ?? r.clubName ?? '').length)
  assert.deepEqual(twice.map(([id]) => id), [])
})

test('every coach has the ten characteristics, each in its range', () => {
  const wrong: string[] = []
  for (const [id, doc] of readAlmanac().people) {
    if (!doc.coach) continue
    for (const kind of CHARACTERISTICS) {
      if (!isCharacteristic(kind, doc.coach.characteristics?.[kind])) wrong.push(`${id}: ${kind}`)
    }
  }
  assert.deepEqual(wrong, [])
})
