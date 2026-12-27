// Tests for the pure current-form helpers: season labels, club-name folding, phase and team votes, and the career and
// national-team row updates. No network, no almanac folder: every record is fabricated here.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LEAGUE_TYPES, SECOND_PHASE, bothStyles, calendarPhase, review, clubKey, phaseVotes, phasesOf, seasonLabel, teamVotes, teamsOf, updateCareer, updateNational, learnLinks } from './current.ts'
import type { CareerRow, Game, NationalRow } from './current.ts'

const game = (o: Partial<Game> & { y: string; c: string }): Game => ({ d: '2026-08-01', s: 2026, k: 'IT1', t: 1, n: 0, p: 1, g: 0, x: 0, ...o })
const nGame = (c: string, y: string, o: Partial<Game> = {}): Game => game({ n: 1, y, c, d: `${y}-06-01`, ...o })
const byId = (row: CareerRow, c: string) => row.club === c
const resolveBy = (names: Record<string, string>) => (c: string) => (c in names ? { club: c, clubName: names[c] } : null)
const nameMatches = (names: Record<string, string>) => (row: CareerRow, c: string) =>
  row.club === c || (!!row.clubName && !row.club && clubKey(row.clubName) === clubKey(names[c] ?? ''))

test('seasonLabel expands split seasons and keeps calendar years', () => {
  assert.equal(seasonLabel('26/27'), '2026/27')
  assert.equal(seasonLabel('99/00'), '1999/00')
  assert.equal(seasonLabel('49/50'), '2049/50')
  assert.equal(seasonLabel('50/51'), '1950/51')
  assert.equal(seasonLabel('2026'), '2026')
  assert.equal(seasonLabel('26/28'), null)
  assert.equal(seasonLabel('2026/27'), null)
  assert.equal(seasonLabel(''), null)
})

test('league types and second phase constants', () => {
  assert.deepEqual([...LEAGUE_TYPES].sort(), [1, 2, 3, 4])
  assert.equal(SECOND_PHASE, 12)
})

test('clubKey folds accents and drops club-type words', () => {
  assert.equal(clubKey('FC Bayern München'), 'bayern munchen')
  assert.equal(clubKey('Sporting Braga'), 'braga')
  assert.equal(clubKey('  Real  Madrid  '), 'madrid')
})

test('phaseVotes votes for and against a second phase competition', () => {
  const league = Array.from({ length: 10 }, (_, i) => game({ y: '26/27', c: '1', k: 'BEL1', t: 1, d: `2026-08-${String(i + 1).padStart(2, '0')}` }))
  const second = [game({ y: '26/27', c: '1', k: 'BEL1', t: 12 }), game({ y: '26/27', c: '1', k: 'BEL1', t: 12 })]
  const votes = phaseVotes([
    { career: [{ season: '2026/27', club: '1', apps: 12 }], games: [...league, ...second], matches: byId },
    { career: [{ season: '2026/27', club: '1', apps: 10 }], games: [...league, ...second], matches: byId },
    { career: [{ season: '2026/27', club: '1', apps: 12 }], games: [...league, second[0], { ...second[1], k: 'SCO1' }], matches: byId },
  ])
  assert.deepEqual(votes.get('BEL1'), { for: 1, against: 1 })
  assert.equal(votes.has('SCO1'), false)
})

test('phaseVotes ignores rows without apps, unplayed games and other seasons or clubs', () => {
  const games = [
    game({ y: '26/27', c: '1', k: 'BEL1', t: 1 }),
    game({ y: '26/27', c: '1', k: 'BEL1', t: 12 }),
    game({ y: '26/27', c: '1', k: 'BEL1', t: 1, p: 0 }),
    game({ y: '25/26', c: '1', k: 'BEL1', t: 12 }),
    game({ y: '26/27', c: '2', k: 'BEL1', t: 12 }),
  ]
  const votes = phaseVotes([{ career: [{ season: '2026/27', club: '1', apps: 2 }, { season: '2026/27', club: '1' }], games, matches: byId }])
  assert.deepEqual(votes.get('BEL1'), { for: 1, against: 0 })
})

test('phasesOf requires two for votes and more than twice the against votes', () => {
  const votes = new Map([
    ['A', { for: 2, against: 0 }],
    ['B', { for: 2, against: 1 }],
    ['C', { for: 3, against: 1 }],
    ['D', { for: 1, against: 0 }],
    ['E', { for: 4, against: 2 }],
  ])
  assert.deepEqual([...phasesOf(votes)].sort(), ['A', 'C'])
})

test('updateCareer raises 9/9 to 17/16 and records before and after', () => {
  const career = [{ season: '2025/26', club: '46', clubName: 'Manchester City', apps: 9, goals: 9 }]
  const games = Array.from({ length: 17 }, (_, i) => game({ y: '25/26', c: '46', k: 'GB1', t: 1, g: i < 16 ? 1 : 0, d: `2026-0${i < 9 ? 1 : 2}-${String((i % 28) + 1).padStart(2, '0')}` }))
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: false, matches: byId, resolve: resolveBy({ '46': 'Manchester City' }) })
  assert.deepEqual(out.career, [{ season: '2025/26', club: '46', clubName: 'Manchester City', apps: 17, goals: 16 }])
  assert.deepEqual(out.updated, [{ season: '2025/26', club: '46', before: { apps: 9, goals: 9, conceded: undefined }, after: { apps: 17, goals: 16, conceded: undefined } }])
  assert.deepEqual(out.added, [])
  assert.deepEqual(out.notes, [])
  assert.deepEqual(career, [{ season: '2025/26', club: '46', clubName: 'Manchester City', apps: 9, goals: 9 }])
})

test('updateCareer adds a second row after a winter transfer', () => {
  const career = [{ season: '2025/26', club: '1', apps: 10, goals: 3 }]
  const games = [
    ...Array.from({ length: 10 }, () => game({ y: '25/26', c: '1', k: 'L1', t: 1, g: 0, d: '2025-09-01' })),
    ...Array.from({ length: 8 }, () => game({ y: '25/26', c: '2', k: 'L1', t: 1, g: 0, d: '2026-01-15' })),
  ]
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: false, matches: byId, resolve: resolveBy({ '1': 'Club Alfa', '2': 'Club Beta' }) })
  assert.deepEqual(out.career, [
    { season: '2025/26', club: '1', apps: 10, goals: 3 },
    { season: '2025/26', club: '2', clubName: 'Club Beta', apps: 8, goals: 0 },
  ])
  assert.deepEqual(out.added, [{ season: '2025/26', club: '2', clubName: 'Club Beta', apps: 8, goals: 0 }])
  assert.deepEqual(out.updated, [])
  assert.deepEqual(out.notes, [])
})

test('updateCareer handles calendar-year leagues', () => {
  const career = [{ season: '2026', club: '1' }]
  const games = [game({ y: '2026', c: '1', k: 'MLS', t: 1, g: 1, d: '2026-03-01' }), game({ y: '2026', c: '1', k: 'MLS', t: 1, g: 2, d: '2026-04-01' })]
  const out = updateCareer({ career, games, phases: new Set(), from: 2026, goalkeeper: false, matches: byId, resolve: resolveBy({}) })
  assert.deepEqual(out.career, [{ season: '2026', club: '1', apps: 2, goals: 3 }])
  assert.equal(out.added.length, 0)
})

test('updateCareer counts a second phase only when its competition is in phases', () => {
  const games = [
    game({ y: '25/26', c: '1', k: 'BEL1', t: 1, g: 1, d: '2025-08-01' }),
    game({ y: '25/26', c: '1', k: 'BEL1', t: 12, g: 2, d: '2026-03-01' }),
  ]
  const base = { career: [], games, from: 2025, goalkeeper: false, matches: byId, resolve: resolveBy({ '1': 'Club Alfa' }) }
  const off = updateCareer({ ...base, phases: new Set() })
  assert.equal(off.added[0].apps, 1)
  assert.equal(off.added[0].goals, 1)
  const on = updateCareer({ ...base, phases: new Set(['BEL1']) })
  assert.equal(on.added[0].apps, 2)
  assert.equal(on.added[0].goals, 3)
})

test('updateCareer ignores cup and European games', () => {
  const games = [
    game({ y: '25/26', c: '1', k: 'L1', t: 1, g: 1 }),
    game({ y: '25/26', c: '1', k: 'CUP', t: 5, g: 2 }),
    game({ y: '25/26', c: '1', k: 'UCL', t: 6, g: 3 }),
    game({ y: '25/26', c: '1', k: 'NAT', t: 1, n: 1, g: 4 }),
  ]
  const out = updateCareer({ career: [], games, phases: new Set(), from: 2025, goalkeeper: false, matches: byId, resolve: resolveBy({ '1': 'Club Alfa' }) })
  assert.deepEqual(out.added, [{ season: '2025/26', club: '1', clubName: 'Club Alfa', apps: 1, goals: 1 }])
})

test('updateCareer never lowers figures and notes data lower on higher row apps', () => {
  const career = [
    { season: '2025/26', club: '1', apps: 20, goals: 5 },
    { season: '2025/26', club: '2', apps: 17, goals: 20 },
  ]
  const games = [
    ...Array.from({ length: 17 }, () => game({ y: '25/26', c: '1', g: 1 })),
    ...Array.from({ length: 17 }, () => game({ y: '25/26', c: '2', g: 1 })),
  ]
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: false, matches: byId, resolve: resolveBy({ '1': 'A', '2': 'B' }) })
  assert.deepEqual(out.career[0], { season: '2025/26', club: '1', apps: 20, goals: 5 })
  assert.deepEqual(out.notes, [{ kind: 'data lower', season: '2025/26', club: '1', rowApps: 20, dataApps: 17 }])
  assert.deepEqual(out.career[1], { season: '2025/26', club: '2', apps: 17, goals: 20 })
  assert.deepEqual(out.updated, [])
})

test('updateCareer writes conceded for a goalkeeper, keeps the zero-goal exception and writes goals when a keeper scores', () => {
  const games = [
    game({ y: '25/26', c: '1', g: 0, x: 1, d: '2025-08-01' }),
    game({ y: '25/26', c: '1', g: 0, x: 2, d: '2025-08-02' }),
    game({ y: '25/26', c: '2', g: 0, x: 3, d: '2025-08-03' }),
    game({ y: '25/26', c: '2', g: 0, x: 4, d: '2025-08-04' }),
    game({ y: '25/26', c: '3', g: 1, x: 1, d: '2025-08-05' }),
    game({ y: '25/26', c: '3', g: 0, x: 1, d: '2025-08-06' }),
  ]
  const career = [
    { season: '2025/26', club: '1', apps: 1, conceded: 0 },
    { season: '2025/26', club: '2', apps: 2 },
    { season: '2025/26', club: '3', apps: 2 },
  ]
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: true, matches: byId, resolve: resolveBy({ '1': 'A', '2': 'B', '3': 'C' }) })
  assert.deepEqual(out.career[0], { season: '2025/26', club: '1', apps: 2, goals: 0, conceded: 3 })
  assert.deepEqual(out.career[1], { season: '2025/26', club: '2', apps: 2, conceded: 7 })
  assert.equal('goals' in out.career[1], false)
  assert.deepEqual(out.career[2], { season: '2025/26', club: '3', apps: 2, goals: 1, conceded: 2 })
})

test('updateCareer pairs a renamed club row that has only clubName and shares a long word', () => {
  const games = [game({ y: '25/26', c: '9', g: 2, d: '2025-08-01' }), game({ y: '25/26', c: '9', g: 1, d: '2025-08-02' })]
  const career = [{ season: '2025/26', clubName: 'Bayer Leverkusen', apps: 1, goals: 0 }]
  const names = { '9': 'Leverkusen' }
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: false, matches: nameMatches(names), resolve: resolveBy(names) })
  assert.deepEqual(out.career, [{ season: '2025/26', clubName: 'Bayer Leverkusen', apps: 2, goals: 3 }])
  assert.deepEqual(out.added, [])
  assert.equal(out.updated.length, 1)
  assert.equal(out.updated[0].club, '9')
})

test('updateCareer adds a row instead of pairing when the name does not share a word or another group lacks a row', () => {
  const games = [
    game({ y: '25/26', c: '9', g: 2, d: '2025-08-01' }),
    game({ y: '25/26', c: '10', g: 1, d: '2025-08-02' }),
  ]
  const career = [{ season: '2025/26', clubName: 'Bayer Leverkusen' }]
  const names = { '9': 'Leverkusen', '10': 'Other Club' }
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: false, matches: nameMatches(names), resolve: resolveBy(names) })
  assert.equal(out.added.length, 2)
  assert.deepEqual(out.career[0], { season: '2025/26', clubName: 'Bayer Leverkusen' })
})

test('updateCareer does not pair a clubName-only row whose name shares no long word', () => {
  const games = [game({ y: '25/26', c: '9', g: 2 })]
  const career = [{ season: '2025/26', clubName: 'Some Name', apps: 1 }]
  const names = { '9': 'Leverkusen' }
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: false, matches: nameMatches(names), resolve: resolveBy(names) })
  assert.equal(out.updated.length, 0)
  assert.deepEqual(out.added, [{ season: '2025/26', club: '9', clubName: 'Leverkusen', apps: 1, goals: 2 }])
  assert.deepEqual(out.career[0], { season: '2025/26', clubName: 'Some Name', apps: 1 })
})

test('updateCareer leaves duplicate rows and notes them', () => {
  const games = [game({ y: '25/26', c: '1', g: 1 })]
  const career = [
    { season: '2025/26', club: '1', apps: 1, goals: 0 },
    { season: '2025/26', club: '1', apps: 0, goals: 0 },
  ]
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: false, matches: byId, resolve: resolveBy({ '1': 'A' }) })
  assert.deepEqual(out.notes, [{ kind: 'duplicate rows', season: '2025/26', club: '1' }])
  assert.deepEqual(out.career, career)
  assert.deepEqual(out.updated, [])
  assert.deepEqual(out.added, [])
})

test('updateCareer notes other season style instead of adding', () => {
  const games = [game({ y: '26/27', c: '1', g: 1 })]
  const career = [{ season: '2026', club: '1', apps: 10 }]
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: false, matches: byId, resolve: resolveBy({ '1': 'A' }) })
  assert.deepEqual(out.notes, [{ kind: 'other season style', season: '2026/27', club: '1' }])
  assert.deepEqual(out.added, [])
  assert.deepEqual(out.career, career)
})

test('updateCareer checks other season style in both directions and within one year', () => {
  const games = [game({ y: '26/27', c: '1' }), game({ y: '26/27', c: '2' })]
  const career = [{ season: '2026', club: '1' }, { season: '2025', club: '2' }]
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: false, matches: byId, resolve: resolveBy({ '1': 'A', '2': 'B' }) })
  assert.deepEqual(out.notes.map((n) => n.kind), ['other season style', 'other season style'])
  assert.deepEqual(out.added, [])
})

test('updateCareer notes unknown club when resolve returns null', () => {
  const out = updateCareer({ career: [], games: [game({ y: '25/26', c: '99' })], phases: new Set(), from: 2025, goalkeeper: false, matches: byId, resolve: () => null })
  assert.deepEqual(out.notes, [{ kind: 'unknown club', season: '2025/26', club: '99' }])
  assert.deepEqual(out.added, [])
})

test('updateCareer orders new rows by start year then first game date after the last row of that year or earlier', () => {
  const career = [
    { season: '2024/25', club: '1', apps: 1 },
    { season: '2026/27', club: '1', apps: 1 },
  ]
  const games = [
    game({ y: '26/27', c: '3', d: '2026-09-01' }),
    game({ y: '26/27', c: '2', d: '2026-08-01' }),
    game({ y: '25/26', c: '4', d: '2025-09-01' }),
    game({ y: '25/26', c: '5', d: '2025-08-01' }),
  ]
  const names = { '2': 'B', '3': 'C', '4': 'D', '5': 'E' }
  const out = updateCareer({ career, games, phases: new Set(), from: 2024, goalkeeper: false, matches: byId, resolve: resolveBy(names) })
  assert.deepEqual(out.added.map((r) => r.club), ['5', '4', '2', '3'])
  assert.deepEqual(out.career.map((r) => [r.season, r.club]), [
    ['2024/25', '1'],
    ['2025/26', '5'],
    ['2025/26', '4'],
    ['2026/27', '1'],
    ['2026/27', '2'],
    ['2026/27', '3'],
  ])
})

test('updateCareer drops old seasons, groups with no played games and unplayed games', () => {
  const games = [
    game({ y: '24/25', c: '1', p: 1, g: 5 }),
    game({ y: '25/26', c: '2', p: 0, g: 3 }),
    game({ y: '25/26', c: '3', p: 1, g: 1 }),
    game({ y: '25/26', c: '3', p: 0, g: 4 }),
  ]
  const out = updateCareer({ career: [], games, phases: new Set(), from: 2025, goalkeeper: false, matches: byId, resolve: resolveBy({ '1': 'A', '2': 'B', '3': 'C' }) })
  assert.deepEqual(out.added, [{ season: '2025/26', club: '3', clubName: 'C', apps: 1, goals: 1 }])
})

test('updateCareer does not mutate the input career or games', () => {
  const career = [{ season: '2025/26', club: '1', apps: 1, goals: 0 }]
  const games = [game({ y: '25/26', c: '1', g: 2 })]
  const before = JSON.parse(JSON.stringify({ career, games }))
  const out = updateCareer({ career, games, phases: new Set(), from: 2025, goalkeeper: true, matches: byId, resolve: resolveBy({ '1': 'A' }) })
  assert.deepEqual({ career, games }, before)
  assert.notEqual(out.career[0], career[0])
})

test('teamVotes votes for a club id whose played national games equal a senior row caps', () => {
  const games = [
    nGame('N1', '2026'),
    nGame('N1', '2026'),
    nGame('N2', '2026'),
    nGame('N1', '2026', { p: 0 }),
    nGame('N1', '2025'),
    nGame('N1', '2026', { n: 0 }),
  ]
  const votes = teamVotes([{ nationalTeam: [{ team: 'NOR', from: 2026, to: 2026, caps: 2 }], games }])
  assert.deepEqual([...votes.get('N1')!], [['NOR', 1]])
  assert.equal(votes.has('N2'), false)
})

test('teamVotes ignores youth rows, short ranges, old years and caps below two', () => {
  const games = [nGame('N1', '2026'), nGame('N1', '2026'), nGame('N2', '2026'), nGame('N2', '2026'), nGame('N3', '2023'), nGame('N3', '2023'), nGame('N4', '2026')]
  const votes = teamVotes([
    { nationalTeam: [{ team: 'NOR', squad: 'U21', from: 2026, to: 2026, caps: 2 }], games },
    { nationalTeam: [{ team: 'NOR', from: 2025, to: 2026, caps: 2 }], games },
    { nationalTeam: [{ team: 'NOR', from: 2023, to: 2023, caps: 2 }], games },
    { nationalTeam: [{ team: 'NOR', from: 2026, to: 2026, caps: 1 }], games },
  ])
  assert.equal(votes.size, 0)
})

test('teamsOf picks a team with at least two votes and two thirds of the id votes', () => {
  const votes = new Map<string, Map<string, number>>([
    ['c1', new Map([['NOR', 2], ['SWE', 1]])],
    ['c2', new Map([['NOR', 2], ['SWE', 2]])],
    ['c3', new Map([['DEN', 1], ['FIN', 1]])],
    ['c4', new Map([['NOR', 3], ['SWE', 2]])],
    ['c5', new Map([['NOR', 1]])],
    ['c6', new Map([['ISL', 2]])],
  ])
  assert.deepEqual([...teamsOf(votes)], [['c1', 'NOR'], ['c6', 'ISL']])
})

test('teamsOf keeps the club id with the most votes when two map to the same team', () => {
  const votes = new Map<string, Map<string, number>>([
    ['c1', new Map([['NOR', 2]])],
    ['c2', new Map([['NOR', 3]])],
    ['c3', new Map([['SWE', 2]])],
  ])
  assert.deepEqual([...teamsOf(votes)], [['c2', 'NOR'], ['c3', 'SWE']])
})

test('updateNational updates a senior single-year row and never lowers figures', () => {
  const games = [
    nGame('N1', '2026', { g: 1, x: 2, d: '2026-03-01' }),
    nGame('N1', '2026', { g: 2, x: 1, d: '2026-06-01' }),
  ]
  const nationalTeam: NationalRow[] = [
    { team: 'NOR', from: 2026, to: 2026, caps: 1, goals: 0, conceded: 0 },
    { team: 'NOR', from: 2025, to: 2025, caps: 2, goals: 5, conceded: 0 },
  ]
  const out = updateNational({ nationalTeam, games, teams: new Map([['N1', 'NOR']]), from: 2025, goalkeeper: true })
  assert.deepEqual(out.nationalTeam[0], { team: 'NOR', from: 2026, to: 2026, caps: 2, goals: 3, conceded: 3 })
  assert.deepEqual(out.nationalTeam[1], { team: 'NOR', from: 2025, to: 2025, caps: 2, goals: 5, conceded: 0 })
  assert.deepEqual(out.updated, [{ season: '2026', club: 'NOR', before: { apps: 1, goals: 0, conceded: 0 }, after: { apps: 2, goals: 3, conceded: 3 } }])
})

test('updateNational leaves a higher row and notes data lower', () => {
  const games = [nGame('N1', '2026', { g: 1 }), nGame('N1', '2026', { g: 1 })]
  const nationalTeam = [{ team: 'NOR', from: 2026, to: 2026, caps: 3, goals: 1 }]
  const out = updateNational({ nationalTeam, games, teams: new Map([['N1', 'NOR']]), from: 2025, goalkeeper: false })
  assert.deepEqual(out.nationalTeam, nationalTeam)
  assert.deepEqual(out.notes, [{ kind: 'data lower', season: '2026', club: 'NOR', rowApps: 3, dataApps: 2 }])
  assert.deepEqual(out.updated, [])
})

test('updateNational adds rows after the last row whose from is at or before the year', () => {
  const games = [
    nGame('N1', '2026', { g: 1, d: '2026-03-01' }),
    nGame('N1', '2026', { g: 1, d: '2026-06-01' }),
    nGame('N2', '2025', { g: 2, d: '2025-03-01' }),
  ]
  const nationalTeam: NationalRow[] = [
    { team: 'NOR', from: 2023, to: 2024, caps: 5 },
    { team: 'NOR', from: 2027, to: 2027, caps: 1 },
  ]
  const out = updateNational({ nationalTeam, games, teams: new Map([['N1', 'NOR'], ['N2', 'SWE']]), from: 2025, goalkeeper: false })
  assert.deepEqual(out.added, [
    { team: 'SWE', from: 2025, to: 2025, caps: 1, goals: 2 },
    { team: 'NOR', from: 2026, to: 2026, caps: 2, goals: 2 },
  ])
  assert.deepEqual(out.nationalTeam, [
    { team: 'NOR', from: 2023, to: 2024, caps: 5 },
    { team: 'SWE', from: 2025, to: 2025, caps: 1, goals: 2 },
    { team: 'NOR', from: 2026, to: 2026, caps: 2, goals: 2 },
    { team: 'NOR', from: 2027, to: 2027, caps: 1 },
  ])
})

test('updateNational notes range row when a senior row covers the year in a longer range', () => {
  const games = [nGame('N1', '2026', { g: 1 }), nGame('N1', '2026', { g: 1 })]
  const nationalTeam = [{ team: 'NOR', from: 2024, to: 2026, caps: 5 }]
  const out = updateNational({ nationalTeam, games, teams: new Map([['N1', 'NOR']]), from: 2025, goalkeeper: false })
  assert.deepEqual(out.nationalTeam, nationalTeam)
  assert.deepEqual(out.notes, [{ kind: 'range row', season: '2026', club: 'NOR' }])
  assert.deepEqual(out.added, [])
})

test('updateNational ignores youth rows and games for unmapped teams', () => {
  const games = [
    nGame('N1', '2026', { g: 1 }),
    nGame('N1', '2026', { g: 1 }),
    nGame('U21', '2026', { g: 5 }),
    nGame('N1', '2024', { g: 9 }),
    nGame('N1', '2026', { g: 9, p: 0 }),
  ]
  const nationalTeam = [{ team: 'NOR', squad: 'U21', from: 2026, to: 2026, caps: 2, goals: 0 }]
  const out = updateNational({ nationalTeam, games, teams: new Map([['N1', 'NOR']]), from: 2025, goalkeeper: false })
  assert.deepEqual(out.nationalTeam, [
    { team: 'NOR', squad: 'U21', from: 2026, to: 2026, caps: 2, goals: 0 },
    { team: 'NOR', from: 2026, to: 2026, caps: 2, goals: 2 },
  ])
  assert.equal(out.updated.length, 0)
})

test('updateNational never lowers goals on equal caps and keeps a keeper without goals member', () => {
  const games = [
    nGame('N1', '2026', { g: 0, x: 1 }),
    nGame('N1', '2026', { g: 0, x: 2 }),
    nGame('N2', '2026'),
    nGame('N2', '2026'),
  ]
  const nationalTeam = [
    { team: 'NOR', from: 2026, to: 2026, caps: 2, goals: 5 },
    { team: 'SWE', from: 2026, to: 2026, caps: 2 },
  ]
  const out = updateNational({ nationalTeam, games, teams: new Map([['N1', 'NOR'], ['N2', 'SWE']]), from: 2025, goalkeeper: true })
  assert.deepEqual(out.nationalTeam[0], { team: 'NOR', from: 2026, to: 2026, caps: 2, goals: 5, conceded: 3 })
  assert.deepEqual(out.nationalTeam[1], { team: 'SWE', from: 2026, to: 2026, caps: 2, conceded: 0 })
  assert.equal('goals' in out.nationalTeam[1], false)
})

test('updateNational does not mutate the input nationalTeam', () => {
  const games = [nGame('N1', '2026', { g: 1 })]
  const nationalTeam = [{ team: 'NOR', from: 2026, to: 2026, caps: 0, goals: 0 }]
  const before = JSON.parse(JSON.stringify(nationalTeam))
  const out = updateNational({ nationalTeam, games, teams: new Map([['N1', 'NOR']]), from: 2025, goalkeeper: false })
  assert.deepEqual(nationalTeam, before)
  assert.notEqual(out.nationalTeam[0], nationalTeam[0])
  assert.equal(out.nationalTeam[0].caps, 1)
})

test('updateNational counts a split-season competition in the year each game was played', () => {
  const games = [nGame('10', '26/27', { d: '2026-09-05', g: 1 }), nGame('10', '26/27', { d: '2027-03-25' }), nGame('10', '2026', { d: '2026-06-20' })]
  const result = updateNational({ nationalTeam: [], games, teams: new Map([['10', 'NOR']]), from: 2025, goalkeeper: false })
  assert.deepEqual(result.nationalTeam, [
    { team: 'NOR', from: 2026, to: 2026, caps: 2, goals: 1 },
    { team: 'NOR', from: 2027, to: 2027, caps: 1, goals: 0 },
  ])
})

test('updateCareer leaves a reserve team out when the player has another club that season', () => {
  const games = [game({ y: '26/27', c: '1' }), game({ y: '26/27', c: '2' })]
  const base = { career: [], phases: new Set<string>(), from: 2025, goalkeeper: false, matches: () => false, resolve: resolveBy({ '1': 'FC Augsburg', '2': 'FC Augsburg II' }) }
  const both = updateCareer({ ...base, games })
  assert.deepEqual(both.added.map((r) => r.clubName), ['FC Augsburg'])
  assert.equal(both.notes[0].kind, 'reserve team left out')
  assert.equal(updateCareer({ ...base, games: games.slice(1) }).added.length, 1)
})

test('updateCareer pairs a club file without a usable id by name and turns a club name into the file', () => {
  const games = [game({ y: '26/27', c: '1' }), game({ y: '26/27', c: '1' })]
  const base = { games, phases: new Set<string>(), from: 2025, goalkeeper: false, matches: () => false, clubName: () => 'CD Nacional', nameOf: () => 'C.D. Nacional' }
  const file = updateCareer({ ...base, career: [{ season: '2026/27', club: 'c-d-nacional-1910', apps: 1, goals: 0 }], resolve: () => ({ clubName: 'CD Nacional' }), settled: () => false })
  assert.deepEqual([file.career.length, file.career[0].club, file.career[0].apps], [1, 'c-d-nacional-1910', 2])
  const named = updateCareer({ ...base, career: [{ season: '2026/27', clubName: 'C.D. Nacional', apps: 1, goals: 0 }], resolve: () => ({ club: 'nacional-1910' }) })
  assert.deepEqual([named.career.length, named.career[0].club, named.career[0].clubName], [1, 'nacional-1910', undefined])
})

test('learnLinks pairs the only unmatched row and club with equal figures', () => {
  const games = [1, 2, 3].map(() => game({ y: '25/26', c: '9' }))
  const player = (club: string, apps: number) => ({ career: [{ season: '2025/26', club, apps, goals: 0 }], games, matches: () => false, nameOf: () => club })
  const key = (row: { club?: string }) => row.club ?? ''
  assert.deepEqual([...learnLinks([player('omonia', 3)], new Set(), () => 'Omonia Nicosia', key).get('9')!], ['omonia'])
  assert.equal(learnLinks([player('omonia', 4)], new Set(), () => 'Omonia Nicosia', key).size, 0)
  assert.equal(learnLinks([player('other', 3)], new Set(), () => 'Omonia Nicosia', key).size, 0)
  assert.equal(learnLinks([player('other', 3), player('other', 3)], new Set(), () => 'Omonia Nicosia', key).size, 1)
})

test('updateNational leaves two rows of the same team and year alone', () => {
  const row = { team: 'ALG', from: 2026, to: 2026, caps: 1, goals: 0 }
  const result = updateNational({ nationalTeam: [row, { ...row }], games: [nGame('10', '2026'), nGame('10', '2026')], teams: new Map([['10', 'ALG']]), goalkeeper: false })
  assert.deepEqual([result.updated.length, result.notes[0].kind], [0, 'duplicate rows'])
})

test('updateCareer notes lower data on a row paired by name instead of adding the club twice', () => {
  const career = [{ season: '2025/26', club: 'dender-1935', apps: 27, goals: 0 }]
  const out = updateCareer({ career, games: [game({ y: '25/26', c: '1' })], phases: new Set(), from: 2025, goalkeeper: false, matches: () => false, resolve: () => ({ clubName: 'FCV Dender EH' }), settled: () => false, nameOf: () => 'Verbroedering Dender', clubName: () => 'FCV Dender EH' })
  assert.deepEqual([out.career, out.added.length, out.notes[0].kind], [career, 0, 'data lower'])
})

test('a league that moved to split seasons gets the new season beside its calendar rows', () => {
  const games = [game({ y: '2025', c: 'tokyo', k: 'JAP1' }), game({ y: '26/27', c: 'tokyo', k: 'JAP1' })]
  const career: CareerRow[] = [{ season: '2025', club: 'tokyo', apps: 1, goals: 0 }, { season: '2026', club: 'tokyo', apps: 9, goals: 1 }]
  const input = { career, games, phases: new Set<string>(), goalkeeper: false, matches: byId, resolve: (c: string) => ({ club: c }) }
  assert.deepEqual(updateCareer(input).notes.map((n) => n.kind), ['other season style'])
  const switched = bothStyles(games, (t) => LEAGUE_TYPES.has(t))
  assert.deepEqual([...switched], ['JAP1'])
  assert.deepEqual(updateCareer({ ...input, switched }).career.map((r) => [r.season, r.apps]), [['2025', 1], ['2026', 9], ['2026/27', 1]])
})

test('a second phase of a calendar-year league takes the year it was played in', () => {
  const phases = new Set(['COLF'])
  assert.equal(calendarPhase(game({ y: '25/26', c: '1', k: 'COLF', t: 12, d: '2026-05-20' }), phases).y, '2026')
  assert.equal(calendarPhase(game({ y: '25/26', c: '1', k: 'A1P2', t: 12, d: '2026-05-20' }), phases).y, '25/26')
  assert.equal(calendarPhase(game({ y: '25/26', c: '1', k: 'COLF', t: 1, d: '2026-05-20' }), phases).y, '25/26')
})

test('reviewed rows go or take their season, and only when the figures are still those that were read', () => {
  const career: CareerRow[] = [{ season: '2024', club: 'a', apps: 3 }, { season: '2025', clubName: 'B', apps: 15, goals: 3 }, { season: '2025/26', club: 'c', apps: 10 }]
  const rows = [{ id: 'x', season: '2025', club: 'B', apps: 15, to: { season: '2023/24' } }, { id: 'x', season: '2025/26', club: 'c', apps: 10, to: null }]
  assert.deepEqual(review(career, rows), [{ season: '2023/24', clubName: 'B', apps: 15, goals: 3 }, { season: '2024', club: 'a', apps: 3 }])
  assert.equal(review(career, [{ id: 'x', season: '2025/26', club: 'c', apps: 11, to: null }]), career)
})
