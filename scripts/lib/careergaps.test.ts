// Tests for the pure career-gap helpers: missing halves, label learning, game rows, Wikipedia parsers, page rows,
// club targets, merging and insertion. No IO, no network.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  fits, gameRows, insertRows, learnClubs, learnLabels, learnSourceClubs, learnTrust, mergeSources, similarTarget, missingCount, missingYears,
  pageRows, parseInfobox, parseSquadre, resolveSourceTarget, resolveSpellTarget, sameTarget, sourceVotesExcluding, spellKey, trustedExcluding,
} from './careergaps.ts'
import type { CareerRow, ParsedSpell, Target, TmGame } from './careergaps.ts'

const game = (o: Partial<TmGame> & { s: number; c: string }): TmGame => ({ k: 'L1', t: 1, a: 1, g: 0, n: 20, ...o })
const splitLookup = () => 'split' as const
const calLookup = () => 'start' as const

test('missingYears: split to calendar change, gap of one season and war years', () => {
  assert.equal(missingYears([{ season: '2012/13' }, { season: '2014' }]).size, 0)
  const gap = missingYears([{ season: '2012/13' }, { season: '2015' }])
  assert.deepEqual([...gap].sort((a, b) => a - b), [2013 * 2 + 1, 2014 * 2, 2014 * 2 + 1])
  assert.equal(missingCount([{ season: '2012/13' }, { season: '2015' }]), 1)
  assert.equal(fits('2014', gap), true)
  assert.equal(fits('2013/14', gap), true)
  assert.equal(fits('2013', gap), false)
  assert.equal(missingYears([{ season: '1913' }, { season: '1919' }]).size, 0)
  const aroundWar = missingYears([{ season: '1912' }, { season: '1920' }])
  assert.equal(fits('1913', aroundWar), true)
  assert.equal(fits('1919', aroundWar), true)
  assert.equal(fits('1915', aroundWar), false)
  assert.equal(missingCount([{ season: '1912' }, { season: '1920' }]), 2)
})

test('missingYears: halves before the fifteenth year are not missing', () => {
  const hs = missingYears([{ season: '2000/01' }, { season: '2006/07' }], '1990')
  assert.equal(fits('2002/03', hs), false)
  assert.equal(fits('2005/06', hs), true)
})

test('learnLabels learns split, calendar start and calendar end conventions', () => {
  const player = (season: string, s = 2013): Parameters<typeof learnLabels>[0][number] => ({
    career: [{ season, club: 'club-a', apps: 10 }],
    games: [game({ s, c: 'tm-a', a: 10 })],
    tmName: () => 'Club A',
    clubNames: () => ['Club A'],
  })
  assert.equal(learnLabels([player('2013/14'), player('2013/14'), player('2013/14')]).lookup('L1', 2013), 'split')
  assert.equal(learnLabels([player('2013'), player('2013'), player('2013')]).lookup('L1', 2013), 'start')
  assert.equal(learnLabels([player('2014'), player('2014'), player('2014')]).lookup('L1', 2013), 'end')
  assert.equal(learnLabels([player('2013/14'), player('2013/14')]).lookup('L1', 2013), null)
  const mixed = learnLabels([player('2013/14'), player('2013/14'), player('2014')])
  assert.equal(mixed.lookup('L1', 2013), null)
  // nearby seasons of the same competition vote together
  const nearby = (s: number) => ({ ...player(`${s}/${String((s + 1) % 100).padStart(2, '0')}`, s) })
  assert.equal(learnLabels([nearby(2011), nearby(2012), nearby(2013)]).lookup('L1', 2013), 'split')
})

test('gameRows: figures only when recorded in full and apps <= 70', () => {
  const halves = new Set([2013 * 2 + 1, 2014 * 2])
  const opts = { halves, lookup: splitLookup, tmName: () => 'Club A' }
  const full = gameRows([game({ s: 2013, c: '1', a: 10, g: 3, n: 20 })], opts)
  assert.deepEqual(full, [{ season: '2013/14', clubName: 'Club A', apps: 10, goals: 3 }])
  const notFull = gameRows([game({ s: 2013, c: '1', a: 10, g: 3, n: 15 })], { ...opts, longest: new Map([['L1|2013', 20]]) })
  assert.deepEqual(notFull, [{ season: '2013/14', clubName: 'Club A' }])
  const tooMany = gameRows([game({ s: 2013, c: '1', a: 80, g: 3, n: 20 })], opts)
  assert.deepEqual(tooMany, [{ season: '2013/14', clubName: 'Club A' }])
  const keeper = gameRows([game({ s: 2013, c: '1', a: 10, g: 0, n: 20 })], { ...opts, goalkeeper: true })
  assert.equal('goals' in keeper[0], false)
  assert.equal(keeper[0].apps, 10)
})

test('gameRows: zero apps only when no club has an app, full and unique; youth teams left out', () => {
  const halves = new Set([2013 * 2 + 1, 2014 * 2])
  const opts = { halves, lookup: splitLookup }
  const zero = gameRows([game({ s: 2013, c: '1', a: 0, g: 0, n: 20 })], { ...opts, tmName: () => 'Club A' })
  assert.deepEqual(zero, [{ season: '2013/14', clubName: 'Club A', apps: 0, goals: 0 }])
  const twoZeros = gameRows([
    game({ s: 2013, c: '1', a: 0, n: 20 }),
    game({ s: 2013, c: '2', a: 0, n: 20 }),
  ], { ...opts, tmName: (c) => `Club ${c}` })
  assert.deepEqual(twoZeros, [])
  const withPositive = gameRows([
    game({ s: 2013, c: '1', a: 5, g: 1, n: 20 }),
    game({ s: 2013, c: '2', a: 0, n: 20 }),
  ], { ...opts, tmName: (c) => `Club ${c}` })
  assert.deepEqual(withPositive, [{ season: '2013/14', clubName: 'Club 1', apps: 5, goals: 1 }])
  const youth = gameRows([
    game({ s: 2013, c: '1', a: 5, n: 20 }),
    game({ s: 2013, c: '2', a: 5, n: 20 }),
    game({ s: 2013, c: '3', a: 5, n: 20 }),
  ], { ...opts, tmName: (c) => (c === '1' ? 'FC Barcelona U19' : c === '2' ? 'Juventus Primavera' : 'Club A') })
  assert.deepEqual(youth, [{ season: '2013/14', clubName: 'Club A', apps: 5, goals: 0 }])
})

test('gameRows sums two groups with the same label and club', () => {
  const halves = new Set([2014 * 2, 2014 * 2 + 1])
  const lookup = (k: string, s: number) => (s === 2013 ? 'end' : 'start') as 'end' | 'start'
  const rows = gameRows([
    game({ s: 2013, c: '1', a: 5, g: 1, n: 20 }),
    game({ s: 2014, c: '1', a: 6, g: 2, n: 20 }),
  ], { halves, lookup, tmName: () => 'Club A' })
  assert.deepEqual(rows, [{ season: '2014', clubName: 'Club A', apps: 11, goals: 3 }])
})

test('parseInfobox parses senior spells with refs, comments, nowrap, loans and open ends', () => {
  const wikitext = `{{Infobox football biography
| name = Test Player
| youthyears1 = 2005–2008
| youthclubs1 = [[Youth FC]]
| years1 = 2008–2010
| clubs1 = [[Club A]]<ref>source</ref>
| caps1 = 20
| goals1 = 5
| years2 = {{nowrap|2010–2011}}
| clubs2 = → [[Club B]] ''(loan)''
| caps2 = 10
| goals2 = 0
| years3 = 2012-13
| clubs3 = [[Club C#History|Club C]]
| caps3 = 7
| goals3 = 1
| years4 = 2014–
| clubs4 = [[Club D]]<!-- comment -->
| caps4 = 3
| goals4 = 0
| years5 = 2016
| clubs5 = Free agent
| caps5 = 0
| goals5 = 0
| nationalyears1 = 2010
| nationalteam1 = [[National team]]
| manageryears1 = 2020
| managerclubs1 = [[Club E]]
}}`
  assert.deepEqual(parseInfobox(wikitext), [
    { from: 2008, to: 2010, open: false, loan: false, club: 'Club A', link: 'Club A', apps: 20, goals: 5 },
    { from: 2010, to: 2011, open: false, loan: true, club: 'Club B', link: 'Club B', apps: 10, goals: 0 },
    { from: 2012, to: 2013, open: false, loan: false, club: 'Club C', link: 'Club C', apps: 7, goals: 1 },
    { from: 2014, to: null, open: true, loan: false, club: 'Club D', link: 'Club D', apps: 3, goals: 0 },
  ])
  const short = parseInfobox(`{{Infobox football biography
| years1 = 2019&ndash;21 | clubs1 = [[Club X]] | caps1 = 12 | goals1 = 4
| years2 = 2019 | clubs2 = Unattached | caps2 = 0 | goals2 = 0
}}`)
  assert.deepEqual(short, [{ from: 2019, to: 2021, open: false, loan: false, club: 'Club X', link: 'Club X', apps: 12, goals: 4 }])
})

test('parseSquadre parses the Italian Squadre template with refs, loans, entities, youth and keeper figures', () => {
  const wikitext = `{{Infobox calciatore
|Squadre = {{Carriera sportivo
 |sport = calcio |pos = P
 |2010-2011|→ {{Calcio Empoli|G}}|27 (2)<ref>note</ref>
 |{{nowrap|2011&ndash;2016}}|[[Unione Sportiva Sampdoria|Sampdoria]]|136 (-18)
 |2009|Treviso |10 (1)
 |2012-2013|{{TA|Portogruaro}}|50 (3)
 |2014|Svincolato|0 (0)
 |2024-|Primavera|20 (5)
}}
|Name = Mario Rossi
|SquadreGiovanili = {{Carriera sportivo
 |2008|Primavera|20 (5)
}}
|SquadreNazionali = {{Carriera sportivo
 |2005|Italia|3 (0)
}}
}}`
  assert.deepEqual(parseSquadre(wikitext), [
    { from: 2010, to: 2011, open: false, loan: true, club: 'Empoli', apps: 27, goals: 2 },
    { from: 2011, to: 2016, open: false, loan: false, club: 'Sampdoria', apps: 136, conceded: 18 },
    { from: 2009, to: 2009, open: false, loan: false, club: 'Treviso', apps: 10, goals: 1 },
    { from: 2012, to: 2013, open: false, loan: false, club: 'Portogruaro', apps: 50, goals: 3 },
  ])
  assert.deepEqual(parseSquadre('|SquadreNazionali = {{Carriera sportivo\n |2008|Italia|3 (0)\n}}'), [])
})

const splitRows: CareerRow[] = [{ season: '2011/12' }, { season: '2012/13' }, { season: '2013/14' }, { season: '2014/15' }]
const calRows: CareerRow[] = [{ season: '2010' }, { season: '2011' }, { season: '2012' }, { season: '2013' }]

test('pageRows: calendar boundary years with two spells give nothing', () => {
  const spells: ParsedSpell[] = [
    { from: 2010, to: 2012, open: false, loan: false, club: 'Club A', link: 'Club A' },
    { from: 2012, to: 2014, open: false, loan: false, club: 'Club B', link: 'Club B' },
  ]
  const rows = pageRows({
    halves: new Set([2012 * 2, 2012 * 2 + 1]),
    career: [{ season: '2009' }, { season: '2015' }],
    spells,
    resolve: (s) => ({ clubName: s.club }),
    rowsFor: () => calRows,
  })
  assert.deepEqual(rows, [])
})

test('pageRows: loan spell takes precedence over the parent club spell', () => {
  const spells: ParsedSpell[] = [
    { from: 2010, to: 2014, open: false, loan: false, club: 'Parent', link: 'Parent' },
    { from: 2012, to: 2013, open: false, loan: true, club: 'Loan', link: 'Loan', apps: 15, goals: 2 },
  ]
  const halves = missingYears([{ season: '2010/11' }, { season: '2014/15' }])
  const rows = pageRows({
    halves,
    career: [{ season: '2010/11' }, { season: '2014/15' }],
    spells,
    resolve: (s) => ({ clubName: s.club }),
    rowsFor: () => splitRows,
  })
  assert.deepEqual(rows.find((r) => r.season === '2012/13'), { season: '2012/13', clubName: 'Loan', apps: 15, goals: 2 })
  assert.deepEqual(rows.find((r) => r.season === '2011/12'), { season: '2011/12', clubName: 'Parent' })
  assert.equal(rows.find((r) => r.season === '2013/14')?.apps, undefined)
})

test('pageRows: single-year spell in split and calendar styles, figures only for one season', () => {
  const split = pageRows({
    halves: new Set([2012 * 2 + 1, 2013 * 2]),
    career: [{ season: '2010/11' }, { season: '2014/15' }],
    spells: [{ from: 2012, to: 2012, open: false, loan: false, club: 'Club A', link: 'Club A', apps: 8, goals: 1 }],
    resolve: (s) => ({ clubName: s.club }),
    rowsFor: () => splitRows,
  })
  assert.deepEqual(split, [{ season: '2012/13', clubName: 'Club A', apps: 8, goals: 1 }])
  const cal = pageRows({
    halves: new Set([2012 * 2, 2012 * 2 + 1]),
    career: [{ season: '2010' }, { season: '2014' }],
    spells: [{ from: 2012, to: 2012, open: false, loan: false, club: 'Club A', link: 'Club A', apps: 8, goals: 1 }],
    resolve: (s) => ({ clubName: s.club }),
    rowsFor: () => calRows,
  })
  assert.deepEqual(cal, [{ season: '2012', clubName: 'Club A', apps: 8, goals: 1 }])
})

test('club targets: own career, id map, votes, unique full name and ambiguous names', () => {
  const ctx = {
    career: [{ season: '2010/11', club: 'own-id' }],
    clubNamesOf: (id: string) => (id === 'own-id' ? ['Club Own'] : id === 'other-id' ? ['Club Other'] : [id]),
    votes: new Map([['en:Linked Club', { club: 'voted-id' }], ['it:Empoli', { club: 'it-id' }]]),
    idMap: new Map([['77', 'source-id']]),
    clubFilesByKey: new Map([['club unique', ['unique-id']], ['club shared', ['a-id', 'b-id']], ['real madrid', ['real-id']]]),
  }
  assert.deepEqual(resolveSpellTarget({ from: 2010, to: 2011, open: false, loan: false, club: 'Own', link: 'Club Own' }, ctx), { club: 'own-id' })
  assert.deepEqual(resolveSpellTarget({ from: 2010, to: 2011, open: false, loan: false, club: 'x', link: 'Linked Club' }, ctx, spellKey('en')), { club: 'voted-id' })
  assert.deepEqual(resolveSpellTarget({ from: 2010, to: 2011, open: false, loan: false, club: 'Empoli' }, ctx, spellKey('it')), { club: 'it-id' })
  assert.deepEqual(resolveSpellTarget({ from: 2010, to: 2011, open: false, loan: false, club: 'x', link: 'Club Unique' }, ctx), { club: 'unique-id' })
  assert.deepEqual(resolveSpellTarget({ from: 2010, to: 2011, open: false, loan: false, club: 'x', link: 'Club Shared' }, ctx), { clubName: 'Club Shared' })
  assert.deepEqual(resolveSpellTarget({ from: 2010, to: 2011, open: false, loan: false, club: 'Real Sporting' }, ctx), { clubName: 'Real Sporting' })
  assert.deepEqual(resolveSpellTarget({ from: 2010, to: 2011, open: false, loan: false, club: 'x', link: 'Club Name (football club)' }, ctx), { clubName: 'Club Name' })
  assert.deepEqual(resolveSourceTarget('77', 'Club Own', ctx), { club: 'source-id' })
  assert.deepEqual(resolveSourceTarget('99', 'Some Source', ctx), { clubName: 'Some Source' })
  assert.equal(sameTarget({ club: 'own-id' }, { clubName: 'Club Own' }, ctx.clubNamesOf), true)
  assert.equal(sameTarget({ club: 'own-id' }, { club: 'other-id' }, ctx.clubNamesOf), false)
})

test('learnClubs votes from rows covered by exactly one spell, keyed by link or display with language', () => {
  const spell = (club: string, link: string | undefined, from: number, to: number): ParsedSpell => ({ from, to, open: false, loan: false, club, ...(link ? { link } : {}) })
  const spells = [spell('Club A', 'Club A', 2010, 2012), spell('Empoli', undefined, 2012, 2015)]
  const career: CareerRow[] = [{ season: '2010/11', club: 'file-a' }, { season: '2011/12', club: 'file-a' }, { season: '2012/13', club: 'file-b' }, { season: '2013/14', club: 'file-b' }]
  const enVotes = learnClubs([{ career, spells }], spellKey('en'))
  const itVotes = learnClubs([{ career, spells }], spellKey('it'))
  assert.deepEqual(enVotes.get('en:Club A'), { club: 'file-a' })
  assert.equal(enVotes.has('it:Empoli'), false)
  assert.deepEqual(itVotes.get('it:Empoli'), { club: 'file-b' })
  assert.equal(itVotes.has('en:Club A'), false)
})

test('mergeSources takes game rows first, then English, then Italian, and reports conflicts', () => {
  const career: CareerRow[] = [{ season: '2010/11' }, { season: '2014/15' }]
  const conflict = mergeSources({ career }, [], [{ season: '2012/13', club: 'en-club' }], [{ season: '2012/13', club: 'it-club' }])
  assert.deepEqual(conflict.rows, [])
  assert.deepEqual(conflict.conflicts, [{ season: '2012/13', en: { club: 'en-club' }, it: { club: 'it-club' } }])
  const same = mergeSources({ career }, [], [{ season: '2012/13', club: 'en-club' }], [{ season: '2012/13', club: 'en-club' }])
  assert.deepEqual(same.conflicts, [])
  assert.deepEqual(same.rows, [{ season: '2012/13', club: 'en-club', source: 'en' }])
  const priority = mergeSources({ career }, [{ season: '2011/12', club: 'game-club', apps: 4 }], [{ season: '2011/12', club: 'en-club' }, { season: '2012/13', club: 'en-club' }], [{ season: '2013/14', club: 'it-club' }])
  assert.deepEqual(priority.rows, [
    { season: '2011/12', club: 'game-club', apps: 4, source: 'games' },
    { season: '2012/13', club: 'en-club', source: 'en' },
    { season: '2013/14', club: 'it-club', source: 'it' },
  ])
})

test('mergeSources keeps two clubs of one season in the same source', () => {
  const career: CareerRow[] = [{ season: '2010/11' }, { season: '2014/15' }]
  const res = mergeSources({ career }, [], [], [
    { season: '2012/13', club: 'it-a', apps: 5 },
    { season: '2012/13', club: 'it-b', apps: 7 },
  ])
  assert.deepEqual(res.rows, [
    { season: '2012/13', club: 'it-a', apps: 5, source: 'it' },
    { season: '2012/13', club: 'it-b', apps: 7, source: 'it' },
  ])
})

test('insertRows inserts by time and leaves existing rows unchanged', () => {
  const career: CareerRow[] = [
    { season: '2010/11', club: 'a', apps: 12, goals: 3 },
    { season: '2014/15', club: 'b' },
  ]
  const before = JSON.stringify(career)
  const rows = insertRows(career, [{ season: '2012/13', club: 'c' }, { season: '2011/12', clubName: 'D' }])
  assert.equal(JSON.stringify(career), before)
  assert.deepEqual(rows.map((r) => r.season), ['2010/11', '2011/12', '2012/13', '2014/15'])
  assert.equal(rows[0], career[0])
  assert.equal(rows[3], career[1])
  assert.deepEqual(rows[0], { season: '2010/11', club: 'a', apps: 12, goals: 3 })
})

test('learnTrust: full comparisons, agreement threshold, pooling and leave-one-out', () => {
  const player = (id: string, s: number, rowApps: number, gameApps = 10, n = 20) => ({
    id,
    career: [{ season: `${s}/${String((s + 1) % 100).padStart(2, '0')}`, club: 'club-a', apps: rowApps }],
    games: [game({ s, c: 'tm-a', a: gameApps, n })],
    tmName: () => 'Club A',
    clubNames: () => ['Club A'],
  })
  assert.equal(learnTrust([player('a', 2013, 10), player('b', 2013, 11), player('c', 2013, 9)], splitLookup).trusted('L1', 2013), false)
  assert.equal(learnTrust([player('a', 2013, 10), player('b', 2013, 11), player('c', 2013, 9), player('d', 2013, 10)], splitLookup).trusted('L1', 2013), true)
  const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, i) => player(id, 2013, i === 0 ? 13 : 10))
  assert.equal(learnTrust(seven, splitLookup).trusted('L1', 2013), true)
  const five = ['a', 'b', 'c', 'd', 'e'].map((id, i) => player(id, 2013, i === 0 ? 13 : 10))
  const trust = learnTrust(five, splitLookup)
  assert.equal(trust.trusted('L1', 2013), false)
  assert.equal(trustedExcluding(trust, trust.contributions.get('a:0') ?? [])('L1', 2013), true)
  const far = ['a', 'b', 'c', 'd'].map((id) => player(id, 2010, 10))
  assert.equal(learnTrust(far, splitLookup).trusted('L1', 2013), false)
  const notFull = learnTrust([player('a', 2013, 10, 10, 15)], splitLookup, { longest: new Map([['L1|2013', 20]]) })
  assert.equal(notFull.trusted('L1', 2013), false)
})

test('gameRows: figures only when every competition is trusted; untrusted zero apps gives no row', () => {
  const halves = new Set([2013 * 2 + 1, 2014 * 2])
  const base = { halves, lookup: splitLookup, tmName: () => 'Club A' }
  const untrusted = gameRows([game({ s: 2013, c: '1', a: 10, g: 2, n: 20 })], { ...base, trusted: () => false })
  assert.deepEqual(untrusted, [{ season: '2013/14', clubName: 'Club A' }])
  const trusted = gameRows([game({ s: 2013, c: '1', a: 10, g: 2, n: 20 })], { ...base, trusted: () => true })
  assert.deepEqual(trusted, [{ season: '2013/14', clubName: 'Club A', apps: 10, goals: 2 }])
  const zeroUntrusted = gameRows([game({ s: 2013, c: '1', a: 0, n: 20 })], { ...base, trusted: () => false })
  assert.deepEqual(zeroUntrusted, [])
  const zeroTrusted = gameRows([game({ s: 2013, c: '1', a: 0, n: 20 })], { ...base, trusted: () => true })
  assert.deepEqual(zeroTrusted, [{ season: '2013/14', clubName: 'Club A', apps: 0, goals: 0 }])
  const mixed = gameRows([
    game({ s: 2013, c: '1', k: 'L1', a: 5, g: 1, n: 20 }),
    game({ s: 2013, c: '1', k: 'L2', a: 5, g: 1, n: 20 }),
  ], { ...base, trusted: (k) => k === 'L1' })
  assert.deepEqual(mixed, [{ season: '2013/14', clubName: 'Club A' }])
})

test('learnSourceClubs: votes, word exception and leave-one-out', () => {
  const player = (id: string, rowClub: string, tmName: string, rowApps = 10, gameApps = 10, extra: Partial<Parameters<typeof learnSourceClubs>[0][number]> = {}) => ({
    id,
    career: [{ season: '2013/14', ...(rowClub.startsWith('name:') ? { clubName: rowClub.slice(5) } : { club: rowClub }), apps: rowApps }],
    games: [game({ s: 2013, c: 'tm-c', a: gameApps, n: 20 })],
    tmName: () => tmName,
    clubNames: (r: { club?: string; clubName?: string }) => (r.clubName ? [r.clubName] : ['File A']),
    ...extra,
  })
  const two = learnSourceClubs([player('a', 'file-a', 'Club Alpha'), player('b', 'file-a', 'Club Alpha', 12, 10)], splitLookup)
  assert.deepEqual(two.votes.get('tm-c'), { club: 'file-a' })
  assert.deepEqual(sourceVotesExcluding(two, two.contributions.get('a:0') ?? []).get('tm-c'), undefined)
  const word = learnSourceClubs([player('a', 'name:Alpha FC', 'Club Alpha')], splitLookup)
  assert.deepEqual(word.votes.get('tm-c'), { clubName: 'Alpha FC' })
  const noWord = learnSourceClubs([player('a', 'name:Other Club', 'Club Beta')], splitLookup)
  assert.equal(noWord.votes.has('tm-c'), false)
  const tooFar = learnSourceClubs([player('a', 'file-a', 'Club Alpha', 10, 13), player('b', 'file-a', 'Club Alpha', 10, 13)], splitLookup)
  assert.equal(tooFar.votes.has('tm-c'), false)
  const twoRows = learnSourceClubs([{ ...player('a', 'file-a', 'Club Alpha'), career: [{ season: '2013/14', club: 'file-a', apps: 10 }, { season: '2013/14', club: 'file-b', apps: 10 }] }], splitLookup)
  assert.equal(twoRows.votes.has('tm-c'), false)
  const twoGroups = learnSourceClubs([{ ...player('a', 'file-a', 'Club Alpha'), games: [game({ s: 2013, c: 'tm-c', a: 10, n: 20 }), game({ s: 2013, c: 'tm-d', a: 5, n: 20 })] }], splitLookup)
  assert.equal(twoGroups.votes.has('tm-c'), false)
})

test('resolveSourceTarget: id map, votes, own career, unique full name, years parenthesis', () => {
  const ctx = {
    career: [{ season: '2010/11', club: 'own-id' }],
    clubNamesOf: (id: string) => (id === 'own-id' ? ['Club Own'] : [id]),
    sourceVotes: new Map([['78', { club: 'vote-file' }]]),
    idMap: new Map([['77', 'id-file']]),
    clubFilesByKey: new Map([['some club', ['unique-id']], ['club own', ['own-id']]]),
  }
  assert.deepEqual(resolveSourceTarget('77', 'Club Own', ctx), { club: 'id-file' })
  assert.deepEqual(resolveSourceTarget('78', 'Club Own', ctx), { club: 'vote-file' })
  assert.deepEqual(resolveSourceTarget('79', 'Club Own', ctx), { club: 'own-id' })
  assert.deepEqual(resolveSourceTarget('80', 'Some Club', ctx), { club: 'unique-id' })
  assert.deepEqual(resolveSourceTarget('81', 'Club Name (- 2014)', ctx), { clubName: 'Club Name' })
  assert.deepEqual(resolveSourceTarget('82', 'Club Name (1969-2020)', ctx), { clubName: 'Club Name' })
  assert.deepEqual(resolveSourceTarget('83', 'Club Name (Reserves)', ctx), { clubName: 'Club Name (Reserves)' })
})

test('similarTarget: one club written two ways, not two clubs with a common generic word', () => {
  assert.ok(similarTarget({ clubName: 'Scunthorpe United F.C.' }, { clubName: 'Scunthorpe' }))
  assert.ok(similarTarget({ clubName: 'Soroksár SC' }, { clubName: 'Soroksári VOSE' }))
  assert.ok(!similarTarget({ clubName: 'Spartak Pleven' }, { clubName: 'Spartak Varna' }))
  assert.ok(!similarTarget({ club: 'a', clubName: undefined }, { club: 'b' }))
})
