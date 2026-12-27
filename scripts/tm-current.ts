// The games since the 2024 season of the players still active, from the same per-game data as tm-career.ts, one slim record per
// game in <cache>/<tm>.json with the day it was read. One request every DELAY_MS after the previous answer; the first
// 403 or 429 stops the run and a rerun resumes from the cache.
// `plan` compares them with the league rows from 2025 on and the senior national-team rows of 2026 and writes what
// would change to scripts/out/open/tm-current-plan.json; `apply` writes it to people/. The rules are in lib/current.ts.
// tm-current-reviewed.json holds what was read by hand: club names that differ, and rows with a wrong club or season.
// Usage: node scripts/tm-current.ts ids | fetch [--ids <file: JSON array of ids>] [--cache <dir>] [--limit N] | plan | apply
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, commit, qidOf, readAlmanac, sleep, type Change, type Doc } from './lib/almanac.ts'
import { LEAGUE_TYPES, SECOND_PHASE, bothStyles, calendarPhase, clubKey, learnLinks, phaseVotes, phasesOf, review, teamVotes, teamsOf, updateCareer, updateNational, type Game, type ReviewedRow } from './lib/current.ts'
import { entities } from './lib/wikidata.ts'

const { rest, flags } = args()
const DELAY_MS = Math.max(1500, Number(process.env.TM_DELAY_MS) || 0)
const UA = process.env.TM_UA || 'almanac-research-scripts/1.0 (football almanac, personal research)'
const FIRST_SEASON = 2024
const idsFile = path.join(OUT, 'open', 'tm-current-ids.json')
const claimOf = (entity: any, property: string): string | undefined =>
  (entity?.claims?.[property] ?? []).filter((c: any) => c.rank !== 'deprecated').map((c: any) => c.mainsnak?.datavalue?.value).find((v: unknown) => typeof v === 'string' && /^\d+$/.test(v))

export function slim(data: any): any[] {
  return (data?.data?.performance ?? [])
    .filter((game: any) => game.gameInformation?.seasonId >= FIRST_SEASON)
    .map((game: any) => {
      const info = game.gameInformation
      const stats = game.statistics
      const goals = stats?.goalStatistics
      return {
        d: String(info.date?.dateTimeUTC ?? '').slice(0, 10), s: info.seasonId, y: info.season?.display, k: info.competitionId,
        t: info.competitionTypeId, n: info.isNationalGame ? 1 : 0, c: String(game.clubsInformation?.club?.clubId ?? ''),
        p: stats?.generalStatistics?.participationState === 'played' ? 1 : 0, g: goals?.goalsScoredTotal ?? 0, x: goals?.opponentGoalsOnThePitch ?? 0,
      }
    })
}

async function clubNamesOf(ids: Iterable<string>): Promise<Record<string, string>> {
  const file = path.join(OUT, 'cache', 'tm', 'clubs.json')
  const names: Record<string, string> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  const need = [...new Set(ids)].filter((c) => c && !(c in names))
  for (let i = 0; i < need.length; i += 50) {
    const batch = need.slice(i, i + 50)
    const res = await fetch(`https://tmapi.transfermarkt.technology/clubs?${batch.map((c) => `ids[]=${c}`).join('&')}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) })
    if (!res.ok) { console.error(`clubs: HTTP ${res.status}`); process.exit(1) }
    for (const c of batch) names[c] = ''
    for (const c of ((await res.json()) as any).data ?? []) names[String(c.id)] = c.name ?? ''
    fs.writeFileSync(file, JSON.stringify(names))
    await sleep(DELAY_MS)
  }
  return names
}

if (rest[0] === 'ids') {
  const active = [...readAlmanac().people].filter(([, p]) => (p.player?.career ?? []).some((r: Doc) => Number(String(r.season).slice(0, 4)) >= FIRST_SEASON))
  const ents = await entities(active.map(([, p]) => qidOf(p)).filter((q): q is string => !!q), 'claims', 'tm')
  const map: Record<string, string> = {}
  for (const [id, p] of active) { const v = claimOf(ents.get(qidOf(p) ?? ''), 'P2446'); if (v) map[id] = v }
  fs.writeFileSync(idsFile, JSON.stringify(map))
  console.log(`${active.length} players with a row from ${FIRST_SEASON} on, ${Object.keys(map).length} with an id`)
} else if (rest[0] === 'fetch') {
  const listed = flags.get('ids')
  const ids = typeof listed === 'string' ? (JSON.parse(fs.readFileSync(listed, 'utf8')) as string[]) : (Object.values(JSON.parse(fs.readFileSync(idsFile, 'utf8'))) as string[])
  const cache = typeof flags.get('cache') === 'string' ? String(flags.get('cache')) : path.join(OUT, 'cache', 'tm-current')
  const limit = Number(flags.get('limit')) || Infinity
  fs.mkdirSync(cache, { recursive: true })
  const todo = [...new Set(ids)].filter((id) => /^\d+$/.test(id) && !fs.existsSync(path.join(cache, `${id}.json`)))
  console.log(`${todo.length} to fetch`)
  let done = 0
  let failed = 0
  for (const id of todo) {
    if (done >= limit) break
    try {
      const res = await fetch(`https://tmapi.transfermarkt.technology/player/${id}/performance-game`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) })
      if (res.status === 403 || res.status === 429) { console.error(`stopped at ${id}: HTTP ${res.status}`); process.exit(1) }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const file = path.join(cache, `${id}.json`)
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ read: new Date().toISOString().slice(0, 10), games: slim(await res.json()) }))
      fs.renameSync(`${file}.tmp`, file)
      if (++done % 50 === 0) console.log(`${new Date().toISOString()} ${done} fetched`)
    } catch (err) {
      failed++
      console.error(`${id}: ${(err as Error).message}`)
      if (failed > 30) { console.error('too many failures, stopped'); process.exit(1) }
      await sleep(5000)
    }
    await sleep(DELAY_MS)
  }
  console.log(`${done} fetched, ${failed} failed`)
} else if (rest[0] === 'plan') {
  const almanac = readAlmanac()
  const map = JSON.parse(fs.readFileSync(idsFile, 'utf8')) as Record<string, string>
  const cache = path.join(OUT, 'cache', 'tm-current')
  const players: { id: string; doc: Doc; games: Game[] }[] = []
  for (const [id, tm] of Object.entries(map)) {
    const file = path.join(cache, `${tm}.json`)
    const doc = almanac.people.get(id)
    if (doc?.player && fs.existsSync(file)) players.push({ id, doc, games: JSON.parse(fs.readFileSync(file, 'utf8')).games })
  }
  const reviewed = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'tm-current-reviewed.json'), 'utf8')) as { clubs: Record<string, string[]>; rows: ReviewedRow[] }
  const every = players.flatMap((p) => p.games)
  const mixedPhases = bothStyles(every, (t) => t === SECOND_PHASE)
  const switched = bothStyles(every, (t) => LEAGUE_TYPES.has(t))
  for (const p of players) {
    p.games = p.games.map((g) => calendarPhase(g, mixedPhases))
    p.doc = { ...p.doc, player: { ...p.doc.player, career: review(p.doc.player.career ?? [], reviewed.rows.filter((r) => r.id === p.id)) } }
  }
  const names = await clubNamesOf(players.flatMap((p) => p.games.filter((g) => !g.n && g.p).map((g) => g.c)))
  const fileOf = new Map<string, string>()
  const idsOf = new Map<string, Set<string>>()
  const clubs = [...almanac.clubs].map(([id, doc]) => ({ id, doc, qid: qidOf(doc) }))
  const ents = await entities(clubs.map((c) => c.qid).filter((q): q is string => !!q), 'claims', 'tmclub')
  for (const { id, qid } of clubs) {
    const v = claimOf(ents.get(qid ?? ''), 'P7223')
    if (!v) continue
    if (!fileOf.has(v)) fileOf.set(v, id)
    idsOf.set(id, new Set([v]))
  }
  const keysOf = new Map(clubs.map(({ id, doc }) => [id, new Set([doc.name, doc.fullName, doc.shortName].filter(Boolean).map(clubKey).filter(Boolean))]))
  const rowKey = (row: Doc): string => row.club ?? `name:${clubKey(row.clubName ?? '')}`
  let links = new Map<string, Set<string>>()
  const matches = (row: Doc, c: string): boolean => {
    if (reviewed.clubs[names[c] ?? '']?.some((label) => label === (row.club ?? row.clubName))) return true
    if (links.get(c)?.has(rowKey(row))) return true
    if (row.club && (idsOf.has(row.club) || fileOf.has(c))) return idsOf.get(row.club)?.has(c) ?? false
    const key = clubKey(names[c] ?? '')
    if (!key) return false
    if (row.club) return keysOf.get(row.club)?.has(key) ?? false
    return clubKey(row.clubName ?? '') === key || (keysOf.get(fileOf.get(c) ?? '')?.has(clubKey(row.clubName ?? '')) ?? false)
  }
  const byKey = new Map<string, string[]>()
  for (const [id, keys] of keysOf) if (!idsOf.has(id)) for (const k of keys) byKey.set(k, [...(byKey.get(k) ?? []), id])
  const resolve = (c: string) => {
    const file = fileOf.get(c)
    if (file) return { club: file }
    const label = reviewed.clubs[names[c] ?? '']?.[0]
    if (label) return almanac.clubs.has(label) ? { club: label } : { clubName: label }
    const same = byKey.get(clubKey(names[c] ?? '')) ?? []
    return same.length === 1 ? { club: same[0] } : names[c] ? { clubName: names[c] } : null
  }
  const votes = phaseVotes(players.map((p) => ({ career: p.doc.player.career ?? [], games: p.games, matches })))
  const phases = phasesOf(votes)
  const seen = new Set(players.flatMap((p) => p.games.map((g) => g.c)))
  const settled = (row: Doc) => [...(idsOf.get(row.club) ?? [])].some((c) => seen.has(c))
  const nameOf = (row: Doc): string => row.clubName ?? almanac.clubs.get(row.club)?.name ?? row.club ?? ''
  const clubName = (c: string) => names[c] ?? ''
  links = learnLinks(players.map((p) => ({ career: p.doc.player.career ?? [], games: p.games, matches, nameOf })), phases, clubName, rowKey)
  for (const [c, keys] of links) for (const key of keys) if (!key.startsWith('name:') && !fileOf.has(c)) fileOf.set(c, key)
  const teams = teamsOf(teamVotes(players.map((p) => ({ nationalTeam: p.doc.player.nationalTeam ?? [], games: p.games }))))
  const out: Doc[] = []
  for (const { id, doc, games } of players) {
    const goalkeeper = doc.player.role === 'goalkeeper'
    const league = updateCareer({ career: doc.player.career ?? [], games, phases, from: 2025, goalkeeper, matches, resolve, settled, nameOf, clubName, switched })
    const national = updateNational({ nationalTeam: doc.player.nationalTeam ?? [], games, teams, from: 2026, goalkeeper })
    out.push({ id, league: { ...league, reviewed: reviewed.rows.some((r) => r.id === id) }, national })
  }
  console.log(`club links learned: ${links.size}`)
  fs.writeFileSync(path.join(OUT, 'open', 'tm-current-plan.json'), JSON.stringify(out))
  const count = (pick: (p: Doc) => unknown[]) => out.reduce((n, p) => n + pick(p).length, 0)
  console.log(`players read: ${players.length} of ${Object.keys(map).length}`)
  console.log(`second phases counted: ${[...phases].join(' ')}; national teams known: ${teams.size}`)
  console.log(`league rows updated ${count((p) => p.league.updated)}, added ${count((p) => p.league.added)}; national rows updated ${count((p) => p.national.updated)}, added ${count((p) => p.national.added)}`)
  const kinds = new Map<string, number>()
  for (const p of out) for (const [side, r] of [['league', p.league], ['national', p.national]] as const) for (const n of r.notes) kinds.set(`${side} ${n.kind}`, (kinds.get(`${side} ${n.kind}`) ?? 0) + 1)
  for (const [kind, n] of kinds) console.log(`note, ${kind}: ${n}`)
} else if (rest[0] === 'apply') {
  const almanac = readAlmanac()
  const plan = JSON.parse(fs.readFileSync(path.join(OUT, 'open', 'tm-current-plan.json'), 'utf8')) as Doc[]
  const changes: Change[] = []
  for (const { id, league, national } of plan) {
    const doc = structuredClone(almanac.people.get(id)!)
    if (league.updated.length || league.added.length || league.reviewed) doc.player.career = league.career
    if (national.updated.length || national.added.length) doc.player.nationalTeam = national.nationalTeam
    if (JSON.stringify(doc) !== JSON.stringify(almanac.people.get(id))) changes.push({ kind: 'person', id, doc })
  }
  console.log(`${changes.length} people to change`)
  process.exit((await commit(changes)) ? 0 : 1)
} else { console.error('Usage: node scripts/tm-current.ts ids | fetch [--ids <file>] [--cache <dir>] [--limit N] | plan | apply'); process.exit(2) }
