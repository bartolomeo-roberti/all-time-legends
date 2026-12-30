// Pure helpers for filling the seasons missing inside footballers' careers from Transfermarkt per-game data and
// Wikipedia career tables and infoboxes. No IO, no network.
import { LEAGUE_TYPES, clubKey } from './current.ts'

export type CareerRow = { season: string; club?: string; clubName?: string; apps?: number; goals?: number; conceded?: number }
export type TmGame = { s: number; c: string; k: string | number; t: number; a: number; g: number; n: number }
export type Convention = 'split' | 'start' | 'end'
export type Target = { club?: string; clubName?: string }
export type GapRow = { season: string; club?: string; clubName?: string; apps?: number; goals?: number; conceded?: number }
export type SourcedRow = GapRow & { source: 'games' | 'en' | 'it' }
export type ParsedSpell = { from: number; to: number | null; open: boolean; loan: boolean; club: string; link?: string; apps?: number; goals?: number; conceded?: number }
export type Conflict = { season: string; en: Target; it: Target }
export type LabelLearner = { lookup: (competition: string, seasonId: number) => Convention | null; votes: Map<string, Map<number, Record<Convention, number>>> }

const startYear = (season: string) => Number(String(season).slice(0, 4))
const splitLabel = (y: number) => `${y}/${String((y + 1) % 100).padStart(2, '0')}`
const isWar = (y: number) => (y >= 1914 && y <= 1918) || (y >= 1939 && y <= 1945)
const YOUTH = /\bU-?\d\d\b|\bYouth\b|\bJugend\b|Primavera|Juvenil|Sub-?\d\d/i
const NO_CLUB = /^(?:free agent|unattached|svincolato|inattivo|squalificato|ritirato|retired|senza squadra|nessuna)(?:\b|$)/i
const CONVS: Convention[] = ['split', 'start', 'end']

/** The two half-years a season label covers: split Y/Y+1 -> second half of Y and first half of Y+1, Y -> both halves. */
export function labelHalves(label: string): [number, number] | null {
  let m = /^(\d{4})\/(\d{2})$/.exec(label)
  if (m) {
    const y = Number(m[1]), b = Number(m[2])
    let end = Math.floor(y / 100) * 100 + b
    if (end <= y) end += 100
    if (end !== y + 1) return null
    return [y * 2 + 1, end * 2]
  }
  m = /^(\d{4})$/.exec(label)
  if (m) { const y = Number(m[1]); return [y * 2, y * 2 + 1] }
  return null
}

/** The halves missing inside a career: maximal runs of two or more uncovered halves between the first and last covered half. */
export function missingYears(career: CareerRow[], born?: string | number): Set<number> {
  const covered = new Set<number>()
  for (const row of career) { const h = labelHalves(String(row.season)); if (h) { covered.add(h[0]); covered.add(h[1]) } }
  const out = new Set<number>()
  if (!covered.size) return out
  let min = Infinity, max = -Infinity
  for (const h of covered) { if (h < min) min = h; if (h > max) max = h }
  const b = born === undefined || born === null || born === '' ? NaN : Number(String(born).slice(0, 4))
  const minYear = Number.isFinite(b) ? b + 15 : -Infinity
  let run: number[] = []
  const flush = () => { if (run.length >= 2) for (const h of run) out.add(h); run = [] }
  for (let h = min; h <= max; h++) {
    const y = Math.floor(h / 2)
    if (covered.has(h) || isWar(y) || y < minYear) { flush(); continue }
    run.push(h)
  }
  flush()
  return out
}

/** The number of whole seasons in the missing runs: floor(length / 2) for each run. */
export function missingCount(career: CareerRow[], born?: string | number): number {
  const hs = [...missingYears(career, born)].sort((a, b) => a - b)
  let n = 0, run = 0, prev: number | null = null
  for (const h of hs) {
    if (prev !== null && h === prev + 1) run++
    else { if (run) n += Math.floor(run / 2); run = 1 }
    prev = h
  }
  if (run) n += Math.floor(run / 2)
  return n
}

/** True when both halves of a label are in the missing set. */
export function fits(label: string, halves: Set<number>): boolean {
  const h = labelHalves(label)
  return !!h && halves.has(h[0]) && halves.has(h[1])
}

const labelFor = (conv: Convention, s: number) => (conv === 'split' ? splitLabel(s) : conv === 'start' ? String(s) : String(s + 1))

export type LabelPlayer = {
  id?: string
  career: CareerRow[]
  games: TmGame[]
  tmName: (clubId: string) => string
  clubNames: (row: CareerRow) => string[]
  clubIds?: (row: CareerRow) => Iterable<string>
}

/** Learns whether a competition's Transfermarkt seasonId S means S/S+1, S or S+1 from rows whose apps match the games. */
export function learnLabels(players: LabelPlayer[]): LabelLearner {
  const votes: Map<string, Map<number, Record<Convention, number>>> = new Map()
  const bump = (k: string, s: number, conv: Convention) => {
    const m = votes.get(k) ?? new Map<number, Record<Convention, number>>()
    const v = m.get(s) ?? { split: 0, start: 0, end: 0 }
    v[conv]++
    m.set(s, v)
    votes.set(k, m)
  }
  for (const p of players) {
    const groups = new Map<string, { s: number; c: string; ks: Set<string>; apps: number }>()
    for (const e of p.games) {
      if (!LEAGUE_TYPES.has(e.t)) continue
      const key = `${e.s}|${e.c}`
      const g = groups.get(key) ?? { s: e.s, c: e.c, ks: new Set<string>(), apps: 0 }
      g.ks.add(String(e.k))
      g.apps += e.a
      groups.set(key, g)
    }
    const list = [...groups.values()]
    for (const row of p.career) {
      if (typeof row.apps !== 'number' || row.apps < 3) continue
      const names = new Set(p.clubNames(row).map(clubKey).filter(Boolean))
      const ids = new Set(p.clubIds ? [...p.clubIds(row)].map(String) : [])
      for (const g of list) {
        if (g.apps !== row.apps) continue
        const tmKey = clubKey(p.tmName(g.c))
        const matched = row.club === g.c || ids.has(String(g.c)) || (!!tmKey && names.has(tmKey))
        if (!matched) continue
        for (const conv of CONVS) if (labelFor(conv, g.s) === row.season) for (const k of g.ks) bump(k, g.s, conv)
      }
    }
  }
  const lookup = (competition: string, seasonId: number): Convention | null => {
    const m = votes.get(competition)
    if (!m) return null
    const total: Record<Convention, number> = { split: 0, start: 0, end: 0 }
    for (const [s, v] of m) if (Math.abs(s - seasonId) <= 4) for (const c of CONVS) total[c] += v[c]
    const sum = total.split + total.start + total.end
    if (sum < 3) return null
    let top: Convention = 'split'
    for (const c of ['start', 'end'] as Convention[]) if (total[c] > total[top]) top = c
    return total[top] >= 0.7 * sum ? top : null
  }
  return { lookup, votes }
}

export type GameRowsOptions = {
  halves: Set<number>
  lookup: (competition: string, seasonId: number) => Convention | null
  tmName: (clubId: string) => string
  resolveClub?: (clubId: string, name: string) => Target | null
  goalkeeper?: boolean
  longest?: Map<string, number>
  full?: number
  trusted?: (competition: string, seasonId: number) => boolean
}

const targetKey = (t: Target) => (t.club ? `c:${t.club}` : `n:${clubKey(t.clubName ?? '')}`)

type LeagueGroup = { s: number; c: string; k: string; ks: Set<string>; apps: number; goals: number; entries: TmGame[] }
function leagueGroups(games: TmGame[]): LeagueGroup[] {
  const groups = new Map<string, LeagueGroup>()
  for (const e of games) {
    if (!LEAGUE_TYPES.has(e.t)) continue
    const key = `${e.s}|${e.c}`
    const g = groups.get(key) ?? { s: e.s, c: e.c, k: String(e.k), ks: new Set<string>(), apps: 0, goals: 0, entries: [] }
    g.ks.add(String(e.k))
    g.apps += e.a
    g.goals += e.g
    g.entries.push(e)
    groups.set(key, g)
  }
  return [...groups.values()]
}
function matchesClub(p: LabelPlayer, row: CareerRow, c: string): boolean {
  if (row.club === c) return true
  if (p.clubIds && [...p.clubIds(row)].some((x) => String(x) === String(c))) return true
  const tmKey = clubKey(p.tmName(c))
  return !!tmKey && p.clubNames(row).some((n) => clubKey(n) === tmKey)
}
function sharesWord(a: string, b: string): boolean {
  const words = new Set(clubKey(a).split(' ').filter((w) => w.length >= 4))
  return clubKey(b).split(' ').some((w) => w.length >= 4 && words.has(w))
}

/** Turns one player's league games into rows for the missing halves, using the learned season convention. */
export function gameRows(games: TmGame[], opts: GameRowsOptions): GapRow[] {
  const longest = opts.longest ?? new Map<string, number>()
  if (!opts.longest) for (const e of games) longest.set(`${e.k}|${e.s}`, Math.max(longest.get(`${e.k}|${e.s}`) ?? 0, e.n))
  const FULL = opts.full ?? 0.95
  const trusted = opts.trusted ?? (() => true)
  const groups = leagueGroups(games)
  type C = { label: string; target: Target; apps: number; goals: number; full: boolean; trusted: boolean; order: number }
  const merged = new Map<string, C>()
  let order = 0
  for (const g of groups) {
    const name = opts.tmName(g.c)
    if (YOUTH.test(name)) continue
    const conv = opts.lookup(g.k, g.s)
    if (!conv) continue
    const label = labelFor(conv, g.s)
    if (!fits(label, opts.halves)) continue
    const full = g.entries.every((e) => {
      const l = longest.get(`${e.k}|${e.s}`) ?? 0
      return l >= 10 && e.n >= FULL * l
    })
    const allTrusted = [...g.ks].every((k) => trusted(k, g.s))
    const target = opts.resolveClub ? opts.resolveClub(g.c, name) : { clubName: name || g.c }
    if (!target || (!target.club && !target.clubName)) continue
    const key = `${label}|${targetKey(target)}`
    const prev = merged.get(key)
    if (prev) { prev.apps += g.apps; prev.goals += g.goals; prev.full = prev.full && full; prev.trusted = prev.trusted && allTrusted }
    else merged.set(key, { label, target, apps: g.apps, goals: g.goals, full, trusted: allTrusted, order: order++ })
  }
  const byLabel = new Map<string, C[]>()
  for (const c of merged.values()) { const arr = byLabel.get(c.label) ?? []; arr.push(c); byLabel.set(c.label, arr) }
  const rows: GapRow[] = []
  for (const [label, list] of byLabel) {
    const positive = list.some((c) => c.apps >= 1)
    const zeros = list.filter((c) => c.apps === 0)
    const chosen = positive ? list.filter((c) => c.apps >= 1) : zeros.length === 1 ? zeros : []
    for (const c of chosen) {
      const usable = c.full && c.trusted
      if (c.apps === 0 && !usable) continue
      const row: GapRow = { season: label, ...(c.target.club ? { club: c.target.club } : { clubName: c.target.clubName }) }
      if (usable && c.apps <= 70) {
        row.apps = c.apps
        if (!(opts.goalkeeper && c.goals === 0)) row.goals = c.goals
      }
      rows.push(row)
    }
  }
  rows.sort((a, b) => startYear(a.season) - startYear(b.season) || a.season.localeCompare(b.season) || targetKey({ club: a.club, clubName: a.clubName }).localeCompare(targetKey({ club: b.club, clubName: b.clubName })))
  return rows
}

export type TrustComparison = { k: string; s: number; ok: boolean }
export type TrustLearner = {
  trusted: (competition: string, seasonId: number) => boolean
  comparisons: Map<string, Map<number, { n: number; ok: number }>>
  contributions: Map<string, TrustComparison[]>
}
/** Trust lookup using the pooled comparisons, optionally without one row's contributions. */
export function trustedExcluding(learner: TrustLearner, excluded: TrustComparison[] = []): (competition: string, seasonId: number) => boolean {
  const delta = new Map<string, Map<number, { n: number; ok: number }>>()
  for (const e of excluded) {
    const m = delta.get(e.k) ?? new Map<number, { n: number; ok: number }>()
    const v = m.get(e.s) ?? { n: 0, ok: 0 }
    v.n++; if (e.ok) v.ok++
    m.set(e.s, v); delta.set(e.k, m)
  }
  return (k, s) => {
    const m = learner.comparisons.get(k)
    if (!m) return false
    let n = 0, ok = 0
    for (const [s2, v] of m) if (Math.abs(s2 - s) <= 2) { n += v.n; ok += v.ok }
    const d = delta.get(k)
    if (d) for (const [s2, v] of d) if (Math.abs(s2 - s) <= 2) { n -= v.n; ok -= v.ok }
    return n >= 4 && ok >= 0.85 * n
  }
}

/** Learns per competition and seasonId whether full game lists give the row's apps (equal or off by at most one). */
export function learnTrust(players: LabelPlayer[], lookup: (competition: string, seasonId: number) => Convention | null, opts: { longest?: Map<string, number>; full?: number } = {}): TrustLearner {
  const longest = opts.longest ?? new Map<string, number>()
  if (!opts.longest) for (const p of players) for (const e of p.games) longest.set(`${e.k}|${e.s}`, Math.max(longest.get(`${e.k}|${e.s}`) ?? 0, e.n))
  const FULL = opts.full ?? 0.95
  const comparisons = new Map<string, Map<number, { n: number; ok: number }>>()
  const contributions = new Map<string, TrustComparison[]>()
  const bump = (k: string, s: number, ok: boolean) => {
    const m = comparisons.get(k) ?? new Map<number, { n: number; ok: number }>()
    const v = m.get(s) ?? { n: 0, ok: 0 }
    v.n++; if (ok) v.ok++
    m.set(s, v); comparisons.set(k, m)
  }
  for (const p of players) {
    const groups = leagueGroups(p.games)
    p.career.forEach((row, idx) => {
      if (typeof row.apps !== 'number') return
      const ck = `${p.id ?? ''}:${idx}`
      for (const g of groups) {
        if (!matchesClub(p, row, g.c)) continue
        const matchingKs = [...g.ks].filter((k) => { const conv = lookup(k, g.s); return !!conv && labelFor(conv, g.s) === row.season })
        if (!matchingKs.length) continue
        const full = g.entries.every((e) => {
          const l = longest.get(`${e.k}|${e.s}`) ?? 0
          return l >= 10 && e.n >= FULL * l
        })
        if (!full) continue
        const ok = Math.abs(g.apps - row.apps) <= 1
        for (const k of matchingKs) {
          bump(k, g.s, ok)
          const arr = contributions.get(ck) ?? []
          arr.push({ k, s: g.s, ok })
          contributions.set(ck, arr)
        }
      }
    })
  }
  const learner: TrustLearner = { comparisons, contributions, trusted: () => false }
  learner.trusted = trustedExcluding(learner, [])
  return learner
}

export type SourceClubVote = { c: string; key: string; target: Target; word: boolean }
export type SourceClubLearner = {
  votes: Map<string, Target>
  counts: Map<string, Map<string, { n: number; word: number; target: Target }>>
  contributions: Map<string, SourceClubVote[]>
}
/** Source-club votes with optional removal of one row's contributions. */
export function sourceVotesExcluding(learner: SourceClubLearner, excluded: SourceClubVote[] = []): Map<string, Target> {
  const delta = new Map<string, Map<string, { n: number; word: number }>>()
  for (const e of excluded) {
    const m = delta.get(e.c) ?? new Map<string, { n: number; word: number }>()
    const v = m.get(e.key) ?? { n: 0, word: 0 }
    v.n++; if (e.word) v.word++
    m.set(e.key, v); delta.set(e.c, m)
  }
  const out = new Map<string, Target>()
  for (const [c, m] of learner.counts) {
    const totals = new Map<string, { n: number; word: number; target: Target }>()
    for (const [key, v] of m) {
      const d = delta.get(c)?.get(key)
      const n = v.n - (d?.n ?? 0), word = v.word - (d?.word ?? 0)
      if (n > 0) totals.set(key, { n, word, target: v.target })
    }
    const total = [...totals.values()].reduce((n, v) => n + v.n, 0)
    if (!total) continue
    const sorted = [...totals.entries()].sort((a, b) => b[1].n - a[1].n)
    const top = sorted[0]
    if (!top) continue
    let chosen: Target | null = null
    if (top[1].n >= 2 && top[1].n >= 0.7 * total) chosen = top[1].target
    else {
      const wordy = sorted.filter(([, v]) => v.n === 1 && v.word >= 1)
      if (wordy.length === 1) chosen = wordy[0][1].target
    }
    if (chosen) out.set(c, chosen)
  }
  return out
}

/** Learns source club id -> row club target from rows whose label has one row and one league group (apps >= 3). */
export function learnSourceClubs(players: LabelPlayer[], lookup: (competition: string, seasonId: number) => Convention | null): SourceClubLearner {
  const counts = new Map<string, Map<string, { n: number; word: number; target: Target }>>()
  const contributions = new Map<string, SourceClubVote[]>()
  for (const p of players) {
    const groups: (LeagueGroup & { label: string })[] = []
    for (const g of leagueGroups(p.games)) {
      const conv = lookup(g.k, g.s)
      if (conv) groups.push({ ...g, label: labelFor(conv, g.s) })
    }
    const rowsByLabel = new Map<string, { row: CareerRow; idx: number }[]>()
    p.career.forEach((row, idx) => {
      const arr = rowsByLabel.get(row.season) ?? []
      arr.push({ row, idx }); rowsByLabel.set(row.season, arr)
    })
    const groupsByLabel = new Map<string, (LeagueGroup & { label: string })[]>()
    for (const g of groups) {
      const arr = groupsByLabel.get(g.label) ?? []
      arr.push(g); groupsByLabel.set(g.label, arr)
    }
    for (const [label, rows] of rowsByLabel) {
      if (rows.length !== 1) continue
      const big = (groupsByLabel.get(label) ?? []).filter((g) => g.apps >= 3)
      if (big.length !== 1) continue
      const { row, idx } = rows[0], g = big[0]
      if (typeof row.apps !== 'number' || Math.abs(g.apps - row.apps) > 2) continue
      const target: Target | null = row.club ? { club: row.club } : row.clubName ? { clubName: row.clubName } : null
      if (!target) continue
      const key = targetKey(target)
      const word = sharesWord(p.tmName(g.c), p.clubNames(row).join(' '))
      const m = counts.get(g.c) ?? new Map<string, { n: number; word: number; target: Target }>()
      const v = m.get(key) ?? { n: 0, word: 0, target }
      v.n++; if (word) v.word++
      m.set(key, v); counts.set(g.c, m)
      const ck = `${p.id ?? ''}:${idx}`
      const arr = contributions.get(ck) ?? []
      arr.push({ c: g.c, key, target, word })
      contributions.set(ck, arr)
    }
  }
  const learner: SourceClubLearner = { votes: new Map(), counts, contributions }
  learner.votes = sourceVotesExcluding(learner, [])
  return learner
}

// Wikipedia parsing

const ENTITIES: Record<string, string> = { ndash: '–', mdash: '–', minus: '-', nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, g) => {
    if (g[0] === '#') {
      const n = g[1].toLowerCase() === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10)
      return Number.isFinite(n) ? String.fromCodePoint(n) : m
    }
    return ENTITIES[g.toLowerCase()] ?? m
  })
}
function stripCommentsRefs(s: string): string {
  return s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref\b[^>]*\/>/gi, '').replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '')
}
function stripTemplates(s: string): string {
  let prev = ''
  for (let i = 0; i < 12 && s !== prev; i++) {
    prev = s
    s = s.replace(/\{\{([^{}]*)\}\}/g, (_, inner) => {
      const parts = String(inner).split('|')
      const name = parts[0].trim().toLowerCase()
      if (['nowrap', 'nobr', 'small', 'nowraptext', 'ubl', 'plainlist', 'hlist', 'smaller'].includes(name)) return parts.slice(1).join(' ')
      return ''
    })
  }
  return s
}
function cleanText(s: string): string {
  return decodeEntities(stripTemplates(stripCommentsRefs(s))).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\u00a0/g, ' ')
}
function plain(s: string): string {
  return cleanText(s).replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, t, d) => (d ?? t)).replace(/\s+/g, ' ').trim()
}
function parseYears(raw: string): { from: number; to: number | null; open: boolean } | null {
  let t = plain(raw).replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim()
  let m = /^(\d{4})\s*-\s*(?:present|presente|oggi|current|now|today|in corso)?$/i.exec(t)
  if (m) return { from: Number(m[1]), to: null, open: true }
  m = /^(\d{4})\s*[-/]\s*(\d{4}|\d{2})$/.exec(t)
  if (m) {
    const from = Number(m[1])
    let to = Number(m[2])
    if (m[2].length === 2) { to = Math.floor(from / 100) * 100 + to; if (to < from) to += 100 }
    if (to < from) return null
    return { from, to, open: false }
  }
  m = /^(\d{4})$/.exec(t)
  if (m) return { from: Number(m[1]), to: Number(m[1]), open: false }
  return null
}
function parseNumber(raw: string): number | undefined {
  const t = plain(raw)
  if (!t || /^[–—-]$/.test(t)) return undefined
  const m = /^(\d+)/.exec(t)
  return m ? Number(m[1]) : undefined
}
function parseClub(raw: string): { club: string; link?: string; loan: boolean } | null {
  const cleaned = cleanText(raw)
  const loan = /→|\(\s*loan\s*\)|\(\s*in prestito\s*\)/i.test(cleaned)
  const lm = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/.exec(cleaned)
  let club = '', link: string | undefined
  if (lm) {
    let target = lm[1].trim()
    const hash = target.indexOf('#')
    if (hash >= 0) target = target.slice(0, hash)
    target = target.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
    const display = (lm[2] ?? lm[1]).replace(/→/g, ' ').replace(/\(\s*(?:loan|in prestito)\s*\)/gi, ' ').replace(/\s+/g, ' ').trim()
    club = display || target
    if (target) link = target
  } else {
    club = cleaned.replace(/→/g, ' ').replace(/\(\s*(?:loan|in prestito)\s*\)/gi, ' ').replace(/\s+/g, ' ').trim()
  }
  if (!club || NO_CLUB.test(club)) return null
  return { club, link, loan }
}

/** Parses the English `Infobox football biography` senior career rows (yearsN/clubsN/capsN/goalsN). */
export function parseInfobox(wikitext: string): ParsedSpell[] {
  const wt = stripCommentsRefs(wikitext)
  const head = /\{\{\s*Infobox football biography/i.exec(wt)
  if (!head) return []
  const start = head.index
  let depth = 0, end = -1
  for (let i = start; i < wt.length - 1; i++) {
    if (wt[i] === '{' && wt[i + 1] === '{') { depth++; i++ }
    else if (wt[i] === '}' && wt[i + 1] === '}') { depth--; i++; if (depth === 0) { end = i; break } }
  }
  if (end < 0) return []
  const body = wt.slice(start + 2, end - 1)
  const parts: string[] = []
  let s = 0, brace = 0, bracket = 0
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (c === '{' && body[i + 1] === '{') { brace++; i++; continue }
    if (c === '}' && body[i + 1] === '}') { brace--; i++; continue }
    if (c === '[' && body[i + 1] === '[') { bracket++; i++; continue }
    if (c === ']' && body[i + 1] === ']') { bracket--; i++; continue }
    if (c === '|' && brace === 0 && bracket === 0) { parts.push(body.slice(s, i)); s = i + 1 }
  }
  parts.push(body.slice(s))
  const params = new Map<string, string>()
  for (const p of parts) {
    const eq = p.indexOf('=')
    if (eq < 0) continue
    params.set(p.slice(0, eq).trim().toLowerCase(), p.slice(eq + 1))
  }
  const nums = new Set<number>()
  for (const k of params.keys()) { const m = /^(?:years|clubs|caps|goals)(\d+)$/.exec(k); if (m) nums.add(Number(m[1])) }
  const rows: ParsedSpell[] = []
  for (const n of [...nums].sort((a, b) => a - b)) {
    const yr = parseYears(params.get(`years${n}`) ?? '')
    if (!yr) continue
    const c = parseClub(params.get(`clubs${n}`) ?? '')
    if (!c) continue
    const apps = parseNumber(params.get(`caps${n}`) ?? '')
    const goals = parseNumber(params.get(`goals${n}`) ?? '')
    rows.push({ ...yr, loan: c.loan, club: c.club, ...(c.link ? { link: c.link } : {}), ...(apps !== undefined ? { apps } : {}), ...(goals !== undefined ? { goals } : {}) })
  }
  return rows
}

// Italian `Squadre` career table (the `Squadre` parameter of {{Carriera sportivo}})
function itStripRefs(text: string): string {
  return text.replace(/<ref\b[^>]*\/>/gi, '').replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '')
}
function itSplitTopLevel(content: string): string[] {
  const parts: string[] = []
  let current = '', links = 0, templates = 0
  for (let i = 0; i < content.length; i++) {
    const a = content[i], b = content[i + 1]
    if (a === '[' && b === '[') { links++; current += '[['; i++ }
    else if (a === ']' && b === ']' && links > 0) { links--; current += ']]'; i++ }
    else if (a === '{' && b === '{') { templates++; current += '{{'; i++ }
    else if (a === '}' && b === '}' && templates > 0) { templates--; current += '}}'; i++ }
    else if (a === '|' && links === 0 && templates === 0) { parts.push(current); current = '' }
    else current += a
  }
  parts.push(current)
  return parts
}
function itCleanText(raw: string): string {
  let out = decodeEntities(raw).replace(/<!--[\s\S]*?-->/g, '')
  out = itStripRefs(out)
  for (let i = 0; i < 10; i++) {
    const next = out.replace(/\{\{\s*(?:simbolo|bandiera)\s*\|[^{}]*\}\}/gi, '')
    if (next === out) break
    out = next
  }
  for (let i = 0; i < 10 && out.includes('[['); i++) {
    const next = out.replace(/\[\[([^\[\]]*)\]\]/g, (_match, inner: string) => {
      const parts = itSplitTopLevel(inner)
      const target = parts[0].trim()
      if (parts.length > 1) {
        const display = parts.slice(1).join('|').trim()
        return display || target.replace(/#.*$/, '').trim()
      }
      return target.replace(/#.*$/, '').trim()
    })
    if (next === out) break
    out = next
  }
  for (let i = 0; i < 20 && /\{\{[^{}]*\}\}/.test(out); i++) {
    const next = out.replace(/\{\{([^{}]*)\}\}/g, (_match, inner: string) => {
      const parts = itSplitTopLevel(inner)
      const name = parts[0].trim()
      if (/^(?:simbolo|bandiera)\b/i.test(name)) return ''
      const calcio = /^calcio\s+(.+)$/i.exec(name)
      if (calcio) return calcio[1].trim()
      if (/^calcio$/i.test(name)) return (parts[1] ?? '').trim()
      if (parts.length > 1) {
        let arg = parts[1].trim()
        const eq = arg.indexOf('=')
        if (eq > 0 && /^[A-Za-z0-9_]+\s*$/.test(arg.slice(0, eq))) arg = arg.slice(eq + 1).trim()
        return arg
      }
      return ''
    })
    if (next === out) break
    out = next
  }
  out = out.replace(/'''?/g, '')
  return out.replace(/\s+/g, ' ').trim()
}
function itCleanClub(raw: string): { club: string; loan: boolean } {
  let text = itCleanText(raw)
  const loan = /→|&rarr;/i.test(text)
  if (loan) text = text.replace(/→|&rarr;/gi, ' ')
  return { club: text.replace(/\s+/g, ' ').trim(), loan }
}
function itParseYears(text: string): { from: number; to: number | null; open: boolean } | null {
  const value = text.trim()
  const open = /^(\d{4})\s*[-–—]\s*$/.exec(value)
  if (open) return { from: Number(open[1]), to: null, open: true }
  const closed = /^(\d{4})\s*[-–—]\s*(\d{4}|\d{2})$/.exec(value)
  if (closed) {
    const from = Number(closed[1])
    let to = Number(closed[2])
    if (closed[2].length === 2) { to = Math.floor(from / 100) * 100 + to; if (to < from) to += 100 }
    if (to < from) return null
    return { from, to, open: false }
  }
  const single = /^(\d{4})$/.exec(value)
  if (single) { const y = Number(single[1]); return { from: y, to: y, open: false } }
  return null
}
function itParseFigures(raw: string): { apps?: number; goals?: number; conceded?: number } {
  const value = itCleanText(raw)
  const out: { apps?: number; goals?: number; conceded?: number } = {}
  if (!value) return out
  const appsMatch = /^(\d+|\?)/.exec(value)
  if (!appsMatch) return out
  if (appsMatch[1] !== '?') out.apps = Number(appsMatch[1])
  const bracket = /\(\s*(-?\d+|\?)\s*\)/.exec(value)
  if (bracket && bracket[1] !== '?') {
    const number = Number(bracket[1])
    if (number < 0) out.conceded = -number
    else out.goals = number
  }
  return out
}

/** Parses the Italian `Squadre` career table from the `{{Carriera sportivo}}` template parameter. */
export function parseSquadre(wikitext: string): ParsedSpell[] {
  if (typeof wikitext !== 'string' || !wikitext) return []
  const source = itStripRefs(wikitext.replace(/<!--[\s\S]*?-->/g, ''))
  const start = /^\s*\|\s*Squadre\s*=/m.exec(source)
  if (!start) return []
  const rest = source.slice(start.index + start[0].length)
  const stops = [
    /^\s*\|\s*Name\s*=/mi,
    /^\s*\|\s*(?:Squadre\s*Nazionali|Squadre\s*Giovanili|Giovanili|Nazionali)\s*=/mi,
    /^\s*\}\}/m,
  ]
  let end = rest.length
  for (const pattern of stops) {
    const match = pattern.exec(rest)
    if (match && match.index < end) end = match.index
  }
  const body = rest.slice(0, end)
  const rows: ParsedSpell[] = []
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('|')) continue
    const columns = itSplitTopLevel(trimmed.slice(1))
    if (columns.length < 2) continue
    const years = itParseYears(itCleanText(columns[0]))
    if (!years) continue
    const { club, loan } = itCleanClub(columns[1] ?? '')
    if (!club || NO_CLUB.test(club) || YOUTH.test(club)) continue
    const figures = itParseFigures(columns[2] ?? '')
    const row: ParsedSpell = { from: years.from, to: years.to, open: years.open, loan, club }
    if (figures.apps !== undefined) row.apps = figures.apps
    if (figures.goals !== undefined) row.goals = figures.goals
    if (figures.conceded !== undefined) row.conceded = figures.conceded
    rows.push(row)
  }
  return rows
}

// Club targets

export type SpellKey = (spell: ParsedSpell) => string | undefined
export type TargetContext = {
  career: CareerRow[]
  clubNamesOf?: (clubId: string) => string[]
  votes?: Map<string, Target>
  sourceVotes?: Map<string, Target>
  idMap?: Map<string, string>
  clubFilesByKey?: Map<string, string[]>
}
/** Complete folded club name: accents and punctuation removed, all words kept. */
export const fullNameKey = (s: string) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/** The vote/lookup key of a spell: language prefix plus its link, else its display name. */
export function spellKey(lang: 'en' | 'it'): SpellKey {
  return (spell) => {
    const raw = String(spell.link ?? spell.club ?? '').trim().replace(/_/g, ' ').replace(/\s+/g, ' ')
    return raw ? `${lang}:${raw}` : undefined
  }
}
function ownCareerTarget(key: string, ctx: TargetContext): Target | null {
  if (!key) return null
  const found: Target[] = []
  for (const row of ctx.career) {
    const keys = new Set<string>()
    if (row.club) {
      for (const n of ctx.clubNamesOf?.(row.club) ?? [row.club]) keys.add(clubKey(n))
      keys.add(clubKey(row.club))
    }
    if (row.clubName) keys.add(clubKey(row.clubName))
    if (!keys.has(key)) continue
    const t: Target = row.club ? { club: row.club } : row.clubName ? { clubName: row.clubName } : {}
    if (t.club || t.clubName) found.push(t)
  }
  if (!found.length) return null
  const uniq = new Map<string, Target>()
  for (const t of found) uniq.set(targetKey(t), t)
  return uniq.size === 1 ? [...uniq.values()][0] : null
}
const stripParen = (s: string) => s.replace(/\s*\([^)]*\)\s*$/, '').trim()
const stripSourceParen = (s: string) => s.replace(/\s*\(\s*[-–—]?\s*(?:19|20)\d{2}\s*(?:[-–—/]\s*(?:(?:19|20)?\d{2,4})?\s*)?\)\s*$/, '').trim()

/** Resolves a Wikipedia spell's link/display name to a club file id or clubName. */
export function resolveSpellTarget(spell: ParsedSpell, ctx: TargetContext, keyOf: SpellKey = spellKey('it')): Target | null {
  const name = spell.link ?? spell.club
  const own = ownCareerTarget(clubKey(name), ctx)
  if (own) return own
  const k = keyOf(spell)
  if (k && ctx.votes?.has(k)) return ctx.votes.get(k)!
  if (ctx.clubFilesByKey) {
    const same = ctx.clubFilesByKey.get(fullNameKey(name)) ?? []
    if (same.length === 1) return { club: same[0] }
  }
  const clubName = stripParen(name) || spell.club
  return clubName ? { clubName } : null
}

/** Resolves a Transfermarkt source club id/name to a club file id or clubName. */
export function resolveSourceTarget(clubId: string, name: string, ctx: TargetContext): Target | null {
  const id = ctx.idMap?.get(String(clubId))
  if (id) return { club: id }
  const vote = ctx.sourceVotes?.get(String(clubId))
  if (vote) return vote
  const own = ownCareerTarget(clubKey(name), ctx)
  if (own) return own
  if (ctx.clubFilesByKey) {
    const same = ctx.clubFilesByKey.get(fullNameKey(name)) ?? []
    if (same.length === 1) return { club: same[0] }
  }
  const clean = stripSourceParen(name)
  return clean ? { clubName: clean } : name ? { clubName: name } : null
}

/** True when two targets denote the same club (same file id, or matching clubKey names). */
export function sameTarget(a: Target, b: Target, clubNamesOf?: (clubId: string) => string[]): boolean {
  if (a.club && b.club) return a.club === b.club
  if (a.club) {
    const names = new Set((clubNamesOf?.(a.club) ?? [a.club]).map(clubKey).filter(Boolean))
    return names.has(clubKey(b.clubName ?? ''))
  }
  if (b.club) {
    const names = new Set((clubNamesOf?.(b.club) ?? [b.club]).map(clubKey).filter(Boolean))
    return names.has(clubKey(a.clubName ?? ''))
  }
  const ka = clubKey(a.clubName ?? ''), kb = clubKey(b.clubName ?? '')
  return !!ka && ka === kb
}

/** Votes from rows covered by exactly one spell: key -> the row's club target. */
export function learnClubs(players: { career: CareerRow[]; spells: ParsedSpell[] }[], keyOf: SpellKey = spellKey('it')): Map<string, Target> {
  const votes = new Map<string, Map<string, { n: number; target: Target }>>()
  for (const p of players) {
    for (const row of p.career) {
      const covering = p.spells.filter((s) => spellCoversSeason(s, row.season))
      if (covering.length !== 1) continue
      const key = keyOf(covering[0])
      if (!key) continue
      const target: Target | null = row.club ? { club: row.club } : row.clubName ? { clubName: row.clubName } : null
      if (!target) continue
      const m = votes.get(key) ?? new Map<string, { n: number; target: Target }>()
      const k = targetKey(target)
      const v = m.get(k) ?? { n: 0, target }
      v.n++
      m.set(k, v)
      votes.set(key, m)
    }
  }
  const out = new Map<string, Target>()
  for (const [key, m] of votes) {
    const total = [...m.values()].reduce((n, v) => n + v.n, 0)
    const top = [...m.values()].sort((a, b) => b.n - a.n)[0]
    if (top && top.n >= 2 && top.n >= 0.7 * total) out.set(key, top.target)
  }
  return out
}

function spellCoversSeason(sp: ParsedSpell, season: string): boolean {
  if (!labelHalves(season)) return false
  const y = startYear(season)
  const single = !sp.open && sp.to !== null && sp.to === sp.from
  if (season.includes('/')) {
    if (single) return season === splitLabel(sp.from - 1) || season === splitLabel(sp.from)
    return sp.from <= y && (sp.to === null || y < sp.to)
  }
  if (single) return y === sp.from
  return sp.from <= y && (sp.to === null || y <= sp.to)
}

// Page rows

export type PageOptions = {
  halves: Set<number>
  career: CareerRow[]
  spells: ParsedSpell[]
  resolve: (spell: ParsedSpell) => Target | null
  rowsFor: (target: Target) => CareerRow[]
  goalkeeper?: boolean
}
const styleOfRow = (r: CareerRow): 'split' | 'calendar' | null => (labelHalves(String(r.season)) ? (String(r.season).includes('/') ? 'split' : 'calendar') : null)
function styleFor(target: Target, year: number, opts: PageOptions): 'split' | 'calendar' | null {
  const near = opts.rowsFor(target).filter((r) => { const y = startYear(r.season); return Number.isFinite(y) && Math.abs(y - year) <= 4 })
  let split = 0, cal = 0
  for (const r of near) { const st = styleOfRow(r); if (st === 'split') split++; else if (st === 'calendar') cal++ }
  const total = split + cal
  if (total >= 3) {
    if (split >= 0.7 * total) return 'split'
    if (cal >= 0.7 * total) return 'calendar'
  }
  let below: CareerRow | undefined, above: CareerRow | undefined
  for (const r of opts.career) {
    const y = startYear(r.season)
    if (!Number.isFinite(y)) continue
    if (y < year && (!below || y > startYear(below.season))) below = r
    else if (y > year && (!above || y < startYear(above.season))) above = r
  }
  if (!below || !above) return null
  const a = styleOfRow(below), b = styleOfRow(above)
  return a && a === b ? a : null
}
function rawCoversYear(sp: ParsedSpell, y: number): boolean {
  return sp.from <= y && (sp.to === null || y <= sp.to)
}

/** Rows for the missing halves of one player from parsed Wikipedia spells. */
export function pageRows(opts: PageOptions): GapRow[] {
  if (!opts.halves.size) return []
  let minY = Infinity, maxY = -Infinity
  for (const h of opts.halves) { const y = Math.floor(h / 2); if (y < minY) minY = y; if (y > maxY) maxY = y }
  const lo = minY - 1, hi = maxY + 1
  const resolved = opts.spells.map((s) => ({ s, t: opts.resolve(s) })).filter((x): x is { s: ParsedSpell; t: Target } => !!x.t && !!(x.t.club || x.t.clubName))
  type Cand = { label: string; target: Target; loan: boolean; figures: boolean; apps?: number; goals?: number; conceded?: number }
  const cands: Cand[] = []
  for (let i = 0; i < resolved.length; i++) {
    const { s: sp, t: target } = resolved[i]
    const single = !sp.open && sp.to !== null && sp.to === sp.from
    const from = Math.max(sp.from, lo)
    const to = sp.to === null ? hi : Math.min(sp.to, hi)
    if (from > to) continue
    for (let y = from; y <= to; y++) {
      const style = styleFor(target, y, opts)
      if (!style) continue
      const push = (label: string, figures: boolean) => {
        if (!fits(label, opts.halves)) return
        cands.push({ label, target, loan: sp.loan, figures, apps: sp.apps, goals: sp.goals, conceded: sp.conceded })
      }
      if (single) {
        if (style === 'calendar') push(String(y), true)
        else {
          const labels = [splitLabel(y - 1), splitLabel(y)]
          const fit = labels.filter((l) => fits(l, opts.halves))
          if (fit.length === 1) push(fit[0], true)
        }
        continue
      }
      if (style === 'split') {
        if (sp.from <= y && (sp.to === null || y < sp.to)) push(splitLabel(y), sp.to !== null && sp.to - sp.from === 1)
      } else {
        if (rawCoversYear(sp, y)) {
          const boundary = y === sp.from || (sp.to !== null && y === sp.to)
          const other = boundary && resolved.some((x, j) => j !== i && rawCoversYear(x.s, y))
          if (!other) push(String(y), sp.to !== null && sp.to - sp.from + 1 === 1)
        }
      }
    }
  }
  const byLabel = new Map<string, Cand[]>()
  for (const c of cands) { const arr = byLabel.get(c.label) ?? []; arr.push(c); byLabel.set(c.label, arr) }
  const rows: GapRow[] = []
  for (const [label, list] of byLabel) {
    const loans = list.filter((c) => c.loan)
    const pool = loans.length ? loans : list
    const uniq = new Map<string, Cand>()
    for (const c of pool) uniq.set(targetKey(c.target), c)
    if (uniq.size !== 1) continue
    const c = [...uniq.values()][0]
    if (!fits(label, opts.halves)) continue
    const row: GapRow = { season: label, ...(c.target.club ? { club: c.target.club } : { clubName: c.target.clubName }) }
    if (c.figures) {
      if (c.apps !== undefined) row.apps = c.apps
      if (c.goals !== undefined && !(opts.goalkeeper && c.goals === 0)) row.goals = c.goals
      if (c.conceded !== undefined) row.conceded = c.conceded
    }
    rows.push(row)
  }
  rows.sort((a, b) => startYear(a.season) - startYear(b.season) || a.season.localeCompare(b.season))
  return rows
}

// Merge and insertion

export type MergePlayer = { career: CareerRow[]; born?: string | number }
const GENERIC = new Set(['athletic', 'atletico', 'atletica', 'club', 'clube', 'deportivo', 'deportes', 'dinamo', 'dynamo', 'esporte', 'esportivo', 'futbol', 'futebol', 'football', 'independiente', 'inter', 'lokomotiv', 'metalurh', 'national', 'nacional', 'olympique', 'racing', 'rangers', 'real', 'rovers', 'slavia', 'spartak', 'sport', 'sportif', 'sporting', 'sportive', 'sportiva', 'sports', 'town', 'union', 'united', 'unione', 'wanderers', 'city', 'calcio', 'arsenal', 'torpedo', 'wacker', 'viktoria', 'eintracht', 'fortuna', 'borussia', 'steaua', 'universitatea', 'internacional', 'america', 'saint', 'santa'])
const nameWords = (t: Target, namesOf?: (clubId: string) => string[]) => (t.club ? namesOf?.(t.club) ?? [t.club] : [t.clubName ?? ''])
  .flatMap((n) => clubKey(n).split(' ')).filter((w) => w.length >= 4 && !GENERIC.has(w)).map((w) => w.slice(0, 6))
/** True when two targets share a distinctive word: the same club written two ways ("Dyskobolia", "Dyskobolia Grodzisk"). */
export function similarTarget(a: Target, b: Target, namesOf?: (clubId: string) => string[]): boolean {
  if (a.club && b.club) return a.club === b.club
  const words = new Set(nameWords(a, namesOf))
  return nameWords(b, namesOf).some((w) => words.has(w))
}

/** Takes game rows first, then English, then Italian for the halves still uncovered; reports page conflicts. */
export function mergeSources(player: MergePlayer, game: GapRow[], en: GapRow[], it: GapRow[], clubNamesOf?: (clubId: string) => string[]): { rows: SourcedRow[]; conflicts: Conflict[] } {
  const remaining = missingYears(player.career, player.born)
  const rows: SourcedRow[] = []
  const acceptSource = (list: GapRow[], source: 'games' | 'en' | 'it', blocked?: Set<string>) => {
    const before = new Set(remaining)
    const accepted: SourcedRow[] = []
    for (const r of list) {
      if (blocked?.has(r.season)) continue
      const h = labelHalves(r.season)
      if (!h || !before.has(h[0]) || !before.has(h[1])) continue
      accepted.push({ ...r, source })
    }
    for (const r of accepted) {
      rows.push(r)
      const h = labelHalves(r.season)!
      remaining.delete(h[0]); remaining.delete(h[1])
    }
  }
  acceptSource(game, 'games')
  const gameLabels = new Set(game.map((r) => r.season))
  const enBy = new Map<string, GapRow[]>(), itBy = new Map<string, GapRow[]>()
  for (const r of en) { const a = enBy.get(r.season) ?? []; a.push(r); enBy.set(r.season, a) }
  for (const r of it) { const a = itBy.get(r.season) ?? []; a.push(r); itBy.set(r.season, a) }
  const conflicts: Conflict[] = []
  const blocked = new Set<string>()
  const toTarget = (r: GapRow): Target => ({ ...(r.club ? { club: r.club } : {}), ...(r.clubName ? { clubName: r.clubName } : {}) })
  for (const [label, ens] of enBy) {
    const its = itBy.get(label)
    if (!its || gameLabels.has(label)) continue
    const h = labelHalves(label)
    if (!h || !remaining.has(h[0]) || !remaining.has(h[1])) continue
    const enT = ens.map(toTarget), itT = its.map(toTarget)
    const common = enT.some((a) => itT.some((b) => sameTarget(a, b, clubNamesOf) || similarTarget(a, b, clubNamesOf)))
    if (common && ens.length === 1 && its.length === 1 && !enT[0].club && itT[0].club) { delete ens[0].clubName; ens[0].club = itT[0].club }
    if (!common) {
      conflicts.push({ season: label, en: enT[0], it: itT[0] })
      blocked.add(label)
    }
  }
  acceptSource(en, 'en', blocked)
  acceptSource(it, 'it', blocked)
  return { rows, conflicts }
}

/** Stable insertion by season start year; existing rows keep their order and content untouched. */
export function insertRows(career: CareerRow[], rows: GapRow[]): CareerRow[] {
  const out = career.slice()
  for (const row of rows) {
    const y = startYear(row.season)
    let at = out.length
    for (let i = 0; i < out.length; i++) if (startYear(out[i].season) > y) { at = i; break }
    out.splice(at, 0, row as CareerRow)
  }
  return out
}
