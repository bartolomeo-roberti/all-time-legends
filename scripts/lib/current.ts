// Pure helpers that bring career rows and senior national-team rows up to date from per-game records. No IO, no network.
export type Game = { d: string; s: number; y: string; k: string; t: number; n: number; c: string; p: number; g: number; x: number }
export type CareerRow = { season: string; club?: string; clubName?: string; apps?: number; goals?: number; conceded?: number }
export type NationalRow = { team: string; squad?: string; from: number; to: number; caps?: number; goals?: number; conceded?: number }
type Figures = { apps?: number; goals?: number; conceded?: number }
type Updated = { season: string; club: string; before: Figures; after: Figures }
type Note = { kind: string; season: string; club: string; rowApps?: number; dataApps?: number }
type Group = { label: string; c: string; apps: number; goals: number; conceded: number; first: string; ks?: Set<string> }

/** "26/27" -> "2026/27", "99/00" -> "1999/00", "2026" -> "2026", anything else null. */
export function seasonLabel(y: string): string | null {
  const m = /^(\d{2})\/(\d{2})$/.exec(y)
  if (m) {
    const start = Number(m[1])
    if (Number(m[2]) !== (start + 1) % 100) return null
    return `${start >= 50 ? 19 : 20}${m[1]}/${m[2]}`
  }
  return /^\d{4}$/.test(y) ? y : null
}

export const LEAGUE_TYPES = new Set([1, 2, 3, 4])
export const SECOND_PHASE = 12

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ')
const STOP = new Set(['fc', 'cf', 'ac', 'sc', 'cd', 'club', 'de', 'the', 'afc', 'ssc', 'as', 'us', 'ud', 'sd', 'rc', 'fk', 'sk', 'if', 'bk', 'sv', 'vfb', 'vfl', 'tsv', 'ca', 'cs', 'cr', 'calcio', 'football', 'futbol', 'futebol', 'clube', 'sporting', 'real', 'olympique', 'sporting'])
/** Club name folded and stripped of club-type words, as in tm-match.ts. */
export const clubKey = (s: string) => fold(s).split(/\s+/).filter((w) => w && !STOP.has(w)).join(' ')

const startYear = (season: string) => Number(season.slice(0, 4))
const isSplit = (season: string) => season.includes('/')
/** The year a national game was played in: a qualifier or Nations League game belongs to a split season, its caps to the year. */
const calendarYear = (g: Game) => (/^\d{4}-/.test(g.d) ? Number(g.d.slice(0, 4)) : null)
const sharesWord = (a: string, b: string) => { const words = new Set(clubKey(a).split(' ').filter((w) => w.length >= 4)); return clubKey(b).split(' ').some((w) => w.length >= 4 && words.has(w)) }

/** Competitions of the given types whose games carry both a calendar-year and a split-season label. */
export function bothStyles(games: Iterable<Game>, counts: (t: number) => boolean): Set<string> {
  const seen = new Map<string, Set<boolean>>()
  for (const g of games) {
    const label = seasonLabel(g.y)
    if (!label || g.n || !g.p || !counts(g.t)) continue
    seen.set(g.k, (seen.get(g.k) ?? new Set<boolean>()).add(isSplit(label)))
  }
  return new Set([...seen].filter(([, styles]) => styles.size === 2).map(([k]) => k))
}

/** A second phase of a calendar-year league labelled with a split season takes the year it was played in. */
export const calendarPhase = (g: Game, phases: Set<string>): Game => (g.t === SECOND_PHASE && phases.has(g.k) && g.y.includes('/') && calendarYear(g) ? { ...g, y: String(calendarYear(g)) } : g)

export type ReviewedRow = { id: string; season: string; club: string; apps: number | null; to: Partial<CareerRow> | null }
/** Rows read by hand against the games: one without `to` goes, the others take its season and figures. */
export function review(career: CareerRow[], reviewed: ReviewedRow[]): CareerRow[] {
  const rows: CareerRow[] = []
  let moved = false
  for (const row of career) {
    const hit = reviewed.find((r) => r.season === row.season && r.club === (row.club ?? row.clubName) && r.apps === (row.apps ?? null))
    if (!hit) { rows.push(row); continue }
    moved = true
    if (hit.to) rows.push({ ...row, ...hit.to })
  }
  return moved ? rows.map((row, i) => ({ row, i })).sort((a, b) => startYear(a.row.season) - startYear(b.row.season) || a.i - b.i).map(({ row }) => row) : career
}

type Voter = { career: CareerRow[]; games: Game[]; matches: (row: CareerRow, c: string) => boolean }
/** Votes on whether a league's apps include the second phase: for each career row and its single type-12 competition. */
export function phaseVotes(players: Voter[]): Map<string, { for: number; against: number }> {
  const votes = new Map<string, { for: number; against: number }>()
  const bump = (k: string, side: 'for' | 'against') => {
    const v = votes.get(k) ?? { for: 0, against: 0 }
    v[side]++
    votes.set(k, v)
  }
  for (const { career, games, matches } of players) {
    const played = games.filter((g) => g.p && !g.n && seasonLabel(g.y))
    for (const row of career) {
      if (row.apps === undefined) continue
      const mine = played.filter((g) => seasonLabel(g.y) === row.season && matches(row, g.c))
      if (!mine.length) continue
      const second = mine.filter((g) => g.t === SECOND_PHASE)
      const competitions = new Set(second.map((g) => g.k))
      if (competitions.size !== 1) continue
      const k = [...competitions][0]
      const league = mine.filter((g) => LEAGUE_TYPES.has(g.t)).length
      if (row.apps === league + second.length) bump(k, 'for')
      else if (row.apps === league) bump(k, 'against')
    }
  }
  return votes
}

export function phasesOf(votes: Map<string, { for: number; against: number }>): Set<string> {
  const out = new Set<string>()
  for (const [k, v] of votes) if (v.for >= 2 && v.for > v.against * 2) out.add(k)
  return out
}

function merge(row: Figures, g: Group, goalkeeper: boolean, hasGoals: boolean): boolean {
  if (row.apps !== undefined && row.apps > g.apps) return false
  if (row.apps === undefined || row.apps < g.apps) {
    row.apps = g.apps
    row.goals = g.goals
    if (goalkeeper) row.conceded = g.conceded
  } else {
    if ((row.goals === undefined || row.goals < g.goals) && !(goalkeeper && !hasGoals && g.goals === 0)) row.goals = g.goals
    if (goalkeeper && row.conceded === undefined) row.conceded = g.conceded
  }
  return true
}

function applyRow(row: CareerRow, g: Group, goalkeeper: boolean, club: string, updated: Updated[], notes: Note[]): void {
  const before: Figures = { apps: row.apps, goals: row.goals, conceded: row.conceded }
  if (!merge(row, g, goalkeeper, 'goals' in row)) {
    notes.push({ kind: 'data lower', season: g.label, club, rowApps: row.apps, dataApps: g.apps })
    return
  }
  const after: Figures = { apps: row.apps, goals: row.goals, conceded: row.conceded }
  if (before.apps !== after.apps || before.goals !== after.goals || before.conceded !== after.conceded) updated.push({ season: g.label, club, before, after })
}

type CareerInput = { career: CareerRow[]; games: Game[]; phases: Set<string>; from?: number; goalkeeper: boolean; matches: (row: CareerRow, c: string) => boolean; resolve: (c: string) => { club?: string; clubName?: string } | null; settled?: (row: CareerRow) => boolean; nameOf?: (row: CareerRow) => string; clubName?: (c: string) => string; switched?: Set<string> }
/** A reserve team's name, whose few games are left out when the player has another club that season. */
const RESERVE = /(?: (?:II|III|B|C|2|U\d\d)| Next Gen| Futuro| Reserves?| 16 FC)$/

/**
 * Club ids for rows whose club carries no usable id: the player's only unmatched row and only unmatched club of a season
 * with the same apps (3 or more) and goals is a vote. A pair stands when the names share a word or two votes agree.
 */
export function learnLinks(players: (Voter & { nameOf: (row: CareerRow) => string })[], phases: Set<string>, clubName: (c: string) => string, rowKey: (row: CareerRow) => string): Map<string, Set<string>> {
  const votes = new Map<string, Map<string, { n: number; word: boolean }>>()
  for (const { career, games, matches, nameOf } of players) {
    const groups = new Map<string, { label: string; c: string; apps: number; goals: number }>()
    for (const g of games) {
      const label = seasonLabel(g.y)
      if (!label || !g.p || g.n || (!LEAGUE_TYPES.has(g.t) && !phases.has(g.k))) continue
      const key = `${label}|${g.c}`
      const grp = groups.get(key) ?? { label, c: g.c, apps: 0, goals: 0 }
      grp.apps++
      grp.goals += g.g
      groups.set(key, grp)
    }
    const list = [...groups.values()]
    for (const g of list) {
      if (g.apps < 3 || career.some((r) => r.season === g.label && matches(r, g.c))) continue
      const same = list.filter((x) => x.label === g.label && x.apps === g.apps)
      const rows = career.filter((r) => r.season === g.label && r.apps === g.apps && (r.goals ?? g.goals) === g.goals && !list.some((x) => x.label === g.label && matches(r, x.c)))
      if (same.length !== 1 || rows.length !== 1) continue
      const m = votes.get(g.c) ?? new Map<string, { n: number; word: boolean }>()
      const v = m.get(rowKey(rows[0])) ?? { n: 0, word: sharesWord(nameOf(rows[0]), clubName(g.c)) }
      v.n++
      m.set(rowKey(rows[0]), v)
      votes.set(g.c, m)
    }
  }
  const out = new Map<string, Set<string>>()
  for (const [c, m] of votes) {
    const total = [...m.values()].reduce((n, v) => n + v.n, 0)
    const keep = [...m].filter(([, v]) => v.word || (v.n >= 2 && v.n * 3 >= total * 2)).map(([key]) => key)
    if (keep.length) out.set(c, new Set(keep))
  }
  return out
}

/** Brings career rows up to date from league and enabled second-phase games, never lowering a figure. */
export function updateCareer(input: CareerInput) {
  const { career, games, phases, goalkeeper, matches, resolve } = input
  const settled = input.settled ?? (() => true)
  const nameOf = input.nameOf ?? ((row: CareerRow) => row.clubName ?? row.club ?? '')
  const clubName = input.clubName ?? ((c: string) => resolve(c)?.clubName ?? '')
  const touched = new Set<CareerRow>()
  const bring = (row: CareerRow, g: Group) => {
    touched.add(row)
    const known = resolve(g.c)
    const file = known?.clubName === undefined ? known?.club : undefined
    if (row.clubName !== undefined && file) { delete row.clubName; row.club = file }
    applyRow(row, g, goalkeeper, row.club ?? g.c, updated, notes)
  }
  const from = input.from ?? 2025
  const rows = career.map((r) => ({ ...r }))
  const updated: Updated[] = []
  const added: CareerRow[] = []
  const notes: Note[] = []
  const groups = new Map<string, Group>()
  for (const g of games) {
    if (g.n || !g.p) continue
    const label = seasonLabel(g.y)
    if (!label || startYear(label) < from) continue
    if (!LEAGUE_TYPES.has(g.t) && !phases.has(g.k)) continue
    const key = `${label}|${g.c}`
    const grp = groups.get(key) ?? { label, c: g.c, apps: 0, goals: 0, conceded: 0, first: g.d, ks: new Set<string>() }
    grp.ks?.add(g.k)
    grp.apps++
    grp.goals += g.g
    grp.conceded += g.x
    if (g.d && (!grp.first || g.d < grp.first)) grp.first = g.d
    groups.set(key, grp)
  }
  const list = [...groups.values()].sort((a, b) => startYear(a.label) - startYear(b.label) || a.label.localeCompare(b.label) || a.first.localeCompare(b.first) || a.c.localeCompare(b.c))
  const byLabel = new Map<string, Group[]>()
  for (const g of list) { const arr = byLabel.get(g.label) ?? []; arr.push(g); byLabel.set(g.label, arr) }
  const unmatched = new Map<string, number>()
  for (const g of list) if (!career.some((r) => r.season === g.label && matches(r, g.c))) unmatched.set(g.label, (unmatched.get(g.label) ?? 0) + 1)
  const newRows: { row: CareerRow; first: string }[] = []
  for (const g of list) {
    const hits = rows.filter((r) => r.season === g.label && matches(r, g.c))
    if (hits.length >= 2) { notes.push({ kind: 'duplicate rows', season: g.label, club: g.c }); continue }
    if (hits.length === 1) { bring(hits[0], g); continue }
    // A league that moved from calendar years to split seasons has both, and each is a season of its own.
    const both = [...(g.ks ?? [])].some((k) => input.switched?.has(k))
    if (!both && rows.some((r) => r.season !== g.label && isSplit(r.season) !== isSplit(g.label) && Math.abs(startYear(r.season) - startYear(g.label)) <= 1 && matches(r, g.c))) {
      notes.push({ kind: 'other season style', season: g.label, club: g.c })
      continue
    }
    const resolved = resolve(g.c)
    if (unmatched.get(g.label) === 1) {
      const labelGroups = byLabel.get(g.label) ?? []
      const cands = rows.filter((r) => r.season === g.label && !(r.club && settled(r)) && !labelGroups.some((x) => matches(r, x.c)))
      if (cands.length === 1 && sharesWord(nameOf(cands[0]), clubName(g.c))) {
        bring(cands[0], g)
        continue
      }
    }
    if (!resolved) { notes.push({ kind: 'unknown club', season: g.label, club: g.c }); continue }
    if (RESERVE.test(clubName(g.c)) && (rows.some((r) => r.season === g.label) || (byLabel.get(g.label) ?? []).length > 1)) {
      notes.push({ kind: 'reserve team left out', season: g.label, club: g.c, dataApps: g.apps })
      continue
    }
    const row: CareerRow = { season: g.label, ...resolved, apps: g.apps, goals: g.goals }
    if (goalkeeper) row.conceded = g.conceded
    newRows.push({ row, first: g.first })
  }
  for (const row of rows) {
    if (row.apps && byLabel.has(row.season) && !touched.has(row) && !(byLabel.get(row.season) ?? []).some((g) => matches(row, g.c))) notes.push({ kind: 'row not in the data', season: row.season, club: nameOf(row), rowApps: row.apps })
  }
  newRows.sort((a, b) => startYear(a.row.season) - startYear(b.row.season) || a.first.localeCompare(b.first))
  for (const { row } of newRows) {
    const y = startYear(row.season)
    let at = 0
    for (let i = 0; i < rows.length; i++) if (startYear(rows[i].season) <= y) at = i + 1
    rows.splice(at, 0, row)
    added.push(row)
  }
  return { career: rows, updated, added, notes }
}

type NationalVoter = { nationalTeam: NationalRow[]; games: Game[] }
/** Votes for a national team per club id, from senior single-year rows whose caps equal that id's played games. */
export function teamVotes(players: NationalVoter[]): Map<string, Map<string, number>> {
  const votes = new Map<string, Map<string, number>>()
  for (const { nationalTeam, games } of players) {
    for (const row of nationalTeam) {
      if (row.squad !== undefined || row.from !== row.to || row.from < 2024 || row.caps === undefined || row.caps < 2) continue
      const counts = new Map<string, number>()
      for (const g of games) {
        if (!g.n || !g.p || calendarYear(g) !== row.from) continue
        counts.set(g.c, (counts.get(g.c) ?? 0) + 1)
      }
      for (const [c, n] of counts) {
        if (n !== row.caps) continue
        const m = votes.get(c) ?? new Map<string, number>()
        m.set(row.team, (m.get(row.team) ?? 0) + 1)
        votes.set(c, m)
      }
    }
  }
  return votes
}

/** Maps club ids to national team codes: a team needs at least 2 votes and two thirds of the id's votes; one id per team. */
export function teamsOf(votes: Map<string, Map<string, number>>): Map<string, string> {
  const chosen = new Map<string, { c: string; votes: number }>()
  for (const [c, m] of votes) {
    let total = 0
    let team = ''
    let top = 0
    for (const [t, n] of m) {
      total += n
      if (n > top) { team = t; top = n }
    }
    if (top < 2 || top * 3 < total * 2) continue
    const prev = chosen.get(team)
    if (!prev || top > prev.votes) chosen.set(team, { c, votes: top })
  }
  const out = new Map<string, string>()
  for (const [team, { c }] of chosen) out.set(c, team)
  return out
}

function applyNational(row: NationalRow, g: Group, goalkeeper: boolean, updated: Updated[], notes: Note[]): void {
  const before: Figures = { apps: row.caps, goals: row.goals, conceded: row.conceded }
  const view: Figures = { apps: row.caps, goals: row.goals, conceded: row.conceded }
  if (!merge(view, g, goalkeeper, 'goals' in row)) {
    notes.push({ kind: 'data lower', season: g.label, club: g.c, rowApps: row.caps, dataApps: g.apps })
    return
  }
  row.caps = view.apps
  if (view.goals !== undefined || 'goals' in row) row.goals = view.goals
  if (view.conceded !== undefined || 'conceded' in row) row.conceded = view.conceded
  const after: Figures = { apps: row.caps, goals: row.goals, conceded: row.conceded }
  if (before.apps !== after.apps || before.goals !== after.goals || before.conceded !== after.conceded) updated.push({ season: g.label, club: g.c, before, after })
}

type NationalInput = { nationalTeam: NationalRow[]; games: Game[]; teams: Map<string, string>; from?: number; goalkeeper: boolean }
/** Brings senior national-team rows up to date from mapped national games, never lowering a figure. */
export function updateNational(input: NationalInput) {
  const { games, teams, goalkeeper } = input
  const from = input.from ?? 2025
  const rows = input.nationalTeam.map((r) => ({ ...r }))
  const updated: Updated[] = []
  const added: NationalRow[] = []
  const notes: Note[] = []
  const groups = new Map<string, Group>()
  for (const g of games) {
    if (!g.p || !g.n) continue
    const year = calendarYear(g)
    if (year === null || year < from) continue
    const team = teams.get(g.c)
    if (!team) continue
    const key = `${year}|${team}`
    const grp = groups.get(key) ?? { label: String(year), c: team, apps: 0, goals: 0, conceded: 0, first: g.d }
    grp.apps++
    grp.goals += g.g
    grp.conceded += g.x
    groups.set(key, grp)
  }
  const list = [...groups.values()].sort((a, b) => Number(a.label) - Number(b.label) || a.c.localeCompare(b.c))
  const newRows: { row: NationalRow; year: number }[] = []
  for (const g of list) {
    const year = Number(g.label)
    const team = g.c
    const exact = rows.filter((r) => r.squad === undefined && r.team === team && r.from === year && r.to === year)
    if (exact.length) {
      if (exact.length === 1) applyNational(exact[0], g, goalkeeper, updated, notes)
      else notes.push({ kind: 'duplicate rows', season: g.label, club: team })
      continue
    }
    if (rows.some((r) => r.squad === undefined && r.team === team && r.from <= year && year <= r.to)) {
      notes.push({ kind: 'range row', season: g.label, club: team })
      continue
    }
    const row: NationalRow = { team, from: year, to: year, caps: g.apps, goals: g.goals }
    if (goalkeeper) row.conceded = g.conceded
    newRows.push({ row, year })
  }
  for (const { row, year } of newRows) {
    let at = 0
    for (let i = 0; i < rows.length; i++) if (rows[i].from <= year) at = i + 1
    rows.splice(at, 0, row)
    added.push(row)
  }
  return { nationalTeam: rows, updated, added, notes }
}
