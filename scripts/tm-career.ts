// League appearances and goals from Transfermarkt's per-game data (the JSON its own player page loads), for the players
// that have appearances on some career rows and not on others. The Transfermarkt id comes from Wikidata P2446. One request
// every DELAY_MS; the first 403/429 stops the run (a rerun resumes from the cache). Each player's games are condensed to one
// line per season, club and competition (league games the player actually played, with goals) and kept in scripts/out/cache/tm/.
// Usage: node scripts/tm-career.ts ids                  (writes scripts/out/open/tm-ids.json)
//        node scripts/tm-career.ts fetch [--limit N]    (fetches the games of the players in tm-ids.json not yet cached)
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, qidOf, readAlmanac, sleep } from './lib/almanac.ts'
import { entities } from './lib/wikidata.ts'

const { rest, flags } = args()
const mode = rest[0]
const open = path.join(OUT, 'open')
const cache = path.join(OUT, 'cache', 'tm')
const DELAY_MS = Number(process.env.TM_DELAY_MS) || 1500
const UA = process.env.TM_UA || 'almanac-research-scripts/1.0 (football almanac, personal research)'

if (mode === 'ids') {
  const almanac = readAlmanac()
  const targets: { id: string; qid: string }[] = []
  for (const [id, p] of almanac.people) {
    const career: any[] = p.player?.career ?? []
    if (career.some((r) => r.apps === undefined) && career.some((r) => r.apps !== undefined)) {
      const qid = qidOf(p)
      if (qid) targets.push({ id, qid })
    }
  }
  const ents = await entities(targets.map((t) => t.qid), 'claims', 'tm')
  const map: Record<string, string> = {}
  let none = 0
  for (const t of targets) {
    const v = (ents.get(t.qid) as any)?.claims?.P2446?.[0]?.mainsnak?.datavalue?.value
    if (typeof v === 'string' && /^\d+$/.test(v)) map[t.id] = v; else none++
  }
  fs.mkdirSync(open, { recursive: true })
  fs.writeFileSync(path.join(open, 'tm-ids.json'), JSON.stringify(map))
  console.log(`${targets.length} players, ${Object.keys(map).length} with a Transfermarkt id, ${none} without`)
} else if (mode === 'fetch') {
  const map = JSON.parse(fs.readFileSync(path.join(open, 'tm-ids.json'), 'utf8')) as Record<string, string>
  fs.mkdirSync(cache, { recursive: true })
  const limit = Number(flags.get('limit')) || Infinity
  const todo = Object.values(map).filter((tm) => !fs.existsSync(path.join(cache, `${tm}.json`)))
  console.log(`${todo.length} to fetch`)
  let n = 0
  for (const tm of todo) {
    if (n >= limit) break
    let res: Response
    try { res = await fetch(`https://tmapi.transfermarkt.technology/player/${tm}/performance-game`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) }) } catch (e) { console.error(`${tm}: ${(e as Error).message}`); await sleep(5000); continue }
    if (res.status === 403 || res.status === 429) { console.error(`stopped at ${tm}: HTTP ${res.status}`); process.exit(1) }
    if (res.status === 404) { fs.writeFileSync(path.join(cache, `${tm}.json`), '[]'); n++; await sleep(DELAY_MS); continue }
    if (!res.ok) { console.error(`${tm}: HTTP ${res.status}`); await sleep(5000); continue }
    const data = ((await res.json()) as any)?.data?.performance ?? []
    // n counts every game the page lists for the player in that season, club and competition (played or not): a season whose
    // n is the whole fixture list is one Transfermarkt has recorded in full.
    const agg = new Map<string, { s: number; c: string; k: string; t: number; a: number; g: number; n: number }>()
    for (const g of data) {
      const gi = g.gameInformation, st = g.statistics
      if (gi?.isNationalGame) continue
      const club = String(g.clubsInformation?.club?.clubId ?? '')
      const key = `${gi.seasonId}|${club}|${gi.competitionId}`
      const e = agg.get(key) ?? { s: gi.seasonId, c: club, k: gi.competitionId, t: gi.competitionTypeId, a: 0, g: 0, n: 0 }
      e.n++
      if (st?.generalStatistics?.participationState === 'played') { e.a++; e.g += st.goalStatistics?.goalsScoredTotal ?? 0 }
      agg.set(key, e)
    }
    fs.writeFileSync(path.join(cache, `${tm}.json`), JSON.stringify([...agg.values()]))
    n++
    if (n % 25 === 0) console.log(`${n} fetched`)
    await sleep(DELAY_MS)
  }
  console.log(`${n} fetched`)
} else { console.error('Usage: node scripts/tm-career.ts ids|fetch'); process.exit(2) }
