// The games since the 2024 season of the players still active, from the same per-game data as tm-career.ts, one slim record per
// game in <cache>/<tm>.json with the day it was read. One request every DELAY_MS after the previous answer; the first
// 403 or 429 stops the run and a rerun resumes from the cache.
// Usage: node scripts/tm-current.ts fetch --ids <file: JSON array of ids> [--cache <dir>] [--limit N]
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, sleep } from './lib/almanac.ts'

const { rest, flags } = args()
const DELAY_MS = Math.max(1500, Number(process.env.TM_DELAY_MS) || 0)
const UA = process.env.TM_UA || 'almanac-research-scripts/1.0 (football almanac, personal research)'
const FIRST_SEASON = 2024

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

if (rest[0] === 'fetch') {
  const ids = JSON.parse(fs.readFileSync(String(flags.get('ids')), 'utf8')) as string[]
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
} else { console.error('Usage: node scripts/tm-current.ts fetch --ids <file> [--cache <dir>] [--limit N]'); process.exit(2) }
