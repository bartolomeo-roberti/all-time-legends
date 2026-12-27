import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sameSeasonTwice } from './seasondupes.ts'

const nameOf = (r: { clubName?: string }) => r.clubName ?? ''
const row = (season: string, clubName: string, apps: number, goals: number) => ({ season, clubName, apps, goals })

test('one season under two labels is found, whichever half of the split season the year names', () => {
  assert.deepEqual(sameSeasonTwice([row('2013/14', 'Racing Club', 10, 0), row('2014', 'Racing Club', 10, 0)], nameOf), [[1, 0]])
  assert.deepEqual(sameSeasonTwice([row('2014', 'Racing Club', 10, 0), row('2014/15', 'Racing', 10, 0)], nameOf), [[0, 1]])
})

test('another club, other figures, a year apart or a handful of games are not the same season', () => {
  const a = row('2014', 'Racing Club', 10, 0)
  assert.deepEqual(sameSeasonTwice([a, row('2013/14', 'Boca Juniors', 10, 0)], nameOf), [])
  assert.deepEqual(sameSeasonTwice([a, row('2013/14', 'Racing Club', 10, 1)], nameOf), [])
  assert.deepEqual(sameSeasonTwice([a, row('2015/16', 'Racing Club', 10, 0)], nameOf), [])
  assert.deepEqual(sameSeasonTwice([row('2014', 'Racing Club', 1, 0), row('2013/14', 'Racing Club', 1, 0)], nameOf), [])
})
