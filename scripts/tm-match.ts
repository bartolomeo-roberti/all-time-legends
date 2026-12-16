// Matches the condensed Transfermarkt games (scripts/out/cache/tm/<tmid>.json) to the empty career rows.
// A row is matched when its club name equals the Transfermarkt club's name (folded, club-type words dropped) and its season is
// the Transfermarkt season (see SEASON below); the figure is the sum over the player's league games for that club and season.
// Usage: node scripts/tm-match.ts calibrate        (how often the figures agree with rows that already have apps, per season convention)
//        node scripts/tm-match.ts plan             (writes scripts/out/open/career-fixes.json, the file apply-career.ts reads)
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, qidOf, readAlmanac, sleep } from './lib/almanac.ts'
import { entities } from './lib/wikidata.ts'

const { rest } = args()
const mode = rest[0] === 'diag' ? 'diag' : rest[0]
const open = path.join(OUT, 'open')
const cache = path.join(OUT, 'cache', 'tm')
const LEAGUE_TYPES = new Set([1, 2, 3, 4])
const almanac = readAlmanac()
const map = JSON.parse(fs.readFileSync(path.join(open, 'tm-ids.json'), 'utf8')) as Record<string, string>

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ')
const STOP = new Set(['fc', 'cf', 'ac', 'sc', 'cd', 'club', 'de', 'the', 'afc', 'ssc', 'as', 'us', 'ud', 'sd', 'rc', 'fk', 'sk', 'if', 'bk', 'sv', 'vfb', 'vfl', 'tsv', 'ca', 'cs', 'cr', 'calcio', 'football', 'futbol', 'futebol', 'clube', 'sporting', 'real', 'olympique', 'sporting'])
const key = (s: string) => fold(s).split(/\s+/).filter((w) => w && !STOP.has(w)).join(' ')

// TM club names, fetched 50 ids at a time and kept in clubs.json
const clubsFile = path.join(cache, 'clubs.json')
const clubNames: Record<string, string> = fs.existsSync(clubsFile) ? JSON.parse(fs.readFileSync(clubsFile, 'utf8')) : {}
async function ensureClubs(ids: string[]): Promise<void> {
  const need = [...new Set(ids)].filter((c) => c && !(c in clubNames))
  for (let i = 0; i < need.length; i += 50) {
    const batch = need.slice(i, i + 50)
    const res = await fetch(`https://tmapi.transfermarkt.technology/clubs?${batch.map((c) => `ids[]=${c}`).join('&')}`, { headers: { 'User-Agent': 'almanac-research-scripts/1.0 (football almanac, personal research)' } })
    if (!res.ok) { console.error(`clubs: HTTP ${res.status}`); process.exit(1) }
    const found = ((await res.json()) as any).data ?? []
    for (const c of batch) clubNames[c] = ''
    for (const c of found) clubNames[String(c.id)] = c.name ?? ''
    fs.writeFileSync(clubsFile, JSON.stringify(clubNames))
    await sleep(1500)
  }
}

type Agg = { s: number; c: string; k: string; t: number; a: number; g: number; n: number }
const games = new Map<string, Agg[]>()
for (const [id, tm] of Object.entries(map)) {
  const f = path.join(cache, `${tm}.json`)
  if (fs.existsSync(f)) games.set(id, JSON.parse(fs.readFileSync(f, 'utf8')))
}
// Transfermarkt club ids of the almanac's clubs, from Wikidata P7223: an exact match, tried before the name.
const tmClub = new Map<string, Set<string>>()
{
  const qids = [...almanac.clubs].map(([id, c]) => ({ id, qid: qidOf(c) })).filter((x): x is { id: string; qid: string } => !!x.qid)
  const ents = await entities(qids.map((x) => x.qid), 'claims', 'tmclub')
  for (const { id, qid } of qids) {
    const v = ((ents.get(qid) as any)?.claims?.P7223 ?? []).map((c: any) => c.mainsnak?.datavalue?.value).filter((x: unknown) => typeof x === 'string' && /^\d+$/.test(x as string))
    if (v.length) tmClub.set(id, new Set(v))
  }
}
const longest = new Map<string, number>()
await ensureClubs([...games.values()].flat().map((e) => e.c))
for (const e of [...games.values()].flat()) longest.set(`${e.k}|${e.s}`, Math.max(longest.get(`${e.k}|${e.s}`) ?? 0, e.n))
const FULL = Number(process.env.TM_FULL) || 0.95
const sum = (rows: Agg[], season: number, club: string, tmIds?: Set<string>) => {
  const r = rows.filter((e) => e.s === season && LEAGUE_TYPES.has(e.t) && ((tmIds?.has(e.c) ?? false) || (club !== '' && key(clubNames[e.c] ?? '') === club)))
  if (!r.length) return undefined
  const full = r.every((e) => (longest.get(`${e.k}|${e.s}`) ?? 0) >= 10 && e.n >= FULL * longest.get(`${e.k}|${e.s}`)!)
  return { a: r.reduce((n, e) => n + e.a, 0), g: r.reduce((n, e) => n + e.g, 0), full }
}

const clubKeys = (clubId?: string, clubName?: string): string[] => {
  const c = clubId ? almanac.clubs.get(clubId) : undefined
  return [clubName, c?.name, c?.fullName, c?.shortName].filter((x): x is string => !!x).map(key).filter(Boolean)
}
/** TM seasons a row's season can stand for: "2013/14" is season 2013; a bare year Y is season Y (calendar leagues) or Y-1 (a season ending in Y). */
const seasonsOf = (s: string): number[] => (/^\d{4}\/\d{2}$/.test(s) ? [Number(s.slice(0, 4))] : /^\d{4}$/.test(s) ? [Number(s), Number(s) - 1] : [])
// The longest game list seen for a competition and season: a season whose list for the player's club is shorter was not recorded in full.


type Fix = { apps: number; goals?: number }
/** The figure for one row, or undefined when the match is not safe. `conv` is the player's own convention for bare years: 0 = season Y, 1 = Y-1, undefined = not known. */
function predict(rows: Agg[], r: any, conv: number | undefined): Fix | undefined {
  const keys = clubKeys(r.club, r.clubName)
  const cands = seasonsOf(r.season)
  if ((!keys.length && !tmClub.has(r.club)) || !cands.length) return undefined
  const hits = cands.map((sn) => (keys.map((k) => sum(rows, sn, k, tmClub.get(r.club))).find(Boolean) ?? (keys.length ? undefined : sum(rows, sn, '', tmClub.get(r.club)))))
  const found = hits.map((h, i) => (h ? i : -1)).filter((i) => i >= 0)
  let pick: number | undefined
  if (found.length === 1) pick = found[0]
  else if (found.length > 1 && conv !== undefined && hits[conv]) pick = conv
  if (pick === undefined) return undefined
  const h = hits[pick]!
  if (!h.full || h.a < 1 || h.a > 70) return undefined
  return { apps: h.a, ...(h.g <= h.a * 3 + 3 ? { goals: h.g } : {}) }
}
/** The player's convention for bare years, from his rows that already have apps (a row is left out when `skip` is given). */
function convention(rows: Agg[], career: any[], skip?: number): number | undefined {
  const votes = [0, 0]
  career.forEach((r, i) => {
    if (i === skip || r.apps === undefined || !/^\d{4}$/.test(r.season)) return
    const keys = clubKeys(r.club, r.clubName)
    seasonsOf(r.season).forEach((sn, ci) => { const h = (keys.map((k) => sum(rows, sn, k, tmClub.get(r.club))).find(Boolean) ?? (keys.length ? undefined : sum(rows, sn, '', tmClub.get(r.club)))); if (h && h.a === r.apps) votes[ci]++ })
  })
  return votes[0] > votes[1] ? 0 : votes[1] > votes[0] ? 1 : undefined
}

const fixes: { id: string; rows: Record<string, Fix> }[] = []
// Rows whose apps were confirmed against a Wikipedia season table in M-CAREER-2: the ground truth for `calibrate --truth`.
const truth = new Set<string>()
if (process.argv.includes('--truth')) for (const l of fs.readFileSync(path.join(open, 'wiki-career.jsonl'), 'utf8').split('\n').filter(Boolean)) { const o = JSON.parse(l); for (const i of Object.keys(o.rows)) truth.add(`${o.id}:${i}`) }
const byDecade: Record<number, number[]> = {}
let right = 0, wrong = 0, silent = 0
for (const [id, rows] of games) {
  const career: any[] = almanac.people.get(id)?.player?.career ?? []
  const out: Record<string, Fix> = {}
  career.forEach((r, i) => {
    if (mode === 'calibrate') {
      if (r.apps === undefined || (truth.size && !truth.has(`${id}:${i}`))) return
      const f = predict(rows, r, convention(rows, career, i))
      if (!f) silent++; else if (f.apps === r.apps) right++; else wrong++
      if (f) { const d = Math.floor(Number(r.season.slice(0, 4)) / 10) * 10; const b = (byDecade[d] ??= [0, 0, 0]); b[0]++; if (f.apps === r.apps) b[1]++; else if (f.apps < r.apps) b[2]++ }
    } else if (r.apps === undefined) {
      const f = predict(rows, r, convention(rows, career))
      if (f) out[i] = f
    }
  })
  if (Object.keys(out).length) fixes.push({ id, rows: out })
}
if (mode === 'calibrate') {
  for (const [d, b] of Object.entries(byDecade)) console.log(`${d}s: ${b[0]} predicted, ${(100 * b[1] / b[0]).toFixed(0)}% equal, ${(100 * b[2] / b[0]).toFixed(0)}% TM lower`)
  console.log(`rows that already have apps, predicted blind: ${right} equal, ${wrong} different, ${silent} no prediction; precision ${(100 * right / Math.max(1, right + wrong)).toFixed(1)}%`)
} else {
  fs.writeFileSync(path.join(open, 'career-fixes.json'), JSON.stringify(fixes))
  console.log(`${fixes.length} players, ${fixes.reduce((n, f) => n + Object.keys(f.rows).length, 0)} rows`)
}
if (mode === 'calibrate' && process.argv.includes('--show')) {
  let n = 0
  for (const [id, rows] of games) {
    const career: any[] = almanac.people.get(id)?.player?.career ?? []
    for (const [i, r] of career.entries()) {
      if (r.apps === undefined || n > 40 || (truth.size && !truth.has(`${id}:${i}`))) continue
      const f = predict(rows, r, convention(rows, career, i))
      if (f && f.apps !== r.apps) { n++; console.log(id, r.season, r.club ?? r.clubName, 'known', r.apps, 'tm', f.apps, '|', rows.filter((e) => LEAGUE_TYPES.has(e.t) && seasonsOf(r.season).includes(e.s)).map((e) => `${e.s}:${clubNames[e.c]}:${e.k}:a${e.a}/n${e.n}/L${longest.get(e.k + '|' + e.s)}`).join(' ; ')) }
    }
  }
}
if (mode === 'diag') {
  const c = { rows: 0, noClub: 0, noSeason: 0, notFull: 0, ok: 0 }
  for (const [id, rows] of games) {
    for (const r of (almanac.people.get(id)?.player?.career ?? []) as any[]) {
      if (r.apps !== undefined) continue
      c.rows++
      const keys = clubKeys(r.club, r.clubName)
      const anyClub = rows.filter((e) => keys.includes(key(clubNames[e.c] ?? '')) || (tmClub.get(r.club)?.has(e.c) ?? false))
      if (!anyClub.length) { c.noClub++; continue }
      const cands = seasonsOf(r.season)
      const hit = anyClub.filter((e) => cands.includes(e.s) && LEAGUE_TYPES.has(e.t))
      if (!hit.length) { c.noSeason++; continue }
      if (!hit.every((e) => e.n >= FULL * (longest.get(`${e.k}|${e.s}`) ?? 99))) { c.notFull++; continue }
      c.ok++
    }
  }
  console.log(c)
}
if (process.argv.includes('--unmatched')) {
  const cnt = new Map<string, { n: number; tm: Set<string> }>()
  for (const [id, rows] of games) for (const r of (almanac.people.get(id)?.player?.career ?? []) as any[]) {
    if (r.apps !== undefined) continue
    const keys = clubKeys(r.club, r.clubName)
    if (rows.some((e) => keys.includes(key(clubNames[e.c] ?? '')) || (tmClub.get(r.club)?.has(e.c) ?? false))) continue
    const name = r.club ? almanac.clubs.get(r.club)?.name ?? r.club : r.clubName
    const x = cnt.get(name) ?? { n: 0, tm: new Set() }
    x.n++
    // the TM clubs the player has in that season
    for (const e of rows.filter((e) => seasonsOf(r.season).includes(e.s) && LEAGUE_TYPES.has(e.t))) x.tm.add(clubNames[e.c] ?? e.c)
    cnt.set(name, x)
  }
  for (const [k, v] of [...cnt].sort((a, b) => b[1].n - a[1].n).slice(0, 30)) console.log(v.n, k, '=>', [...v.tm].slice(0, 3).join(' / '))
}
