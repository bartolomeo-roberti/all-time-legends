// Career rows for players that have none. Sonar Pro lists clubs and seasons; a row is kept only when the judge names the
// club and a season, and league apps and goals only when stated.
// Usage: node scripts/career-new.ts queue <queue.jsonl> --only <ids file>
//        node scripts/career-new.ts apply <out.jsonl> [--apply]
import fs from 'node:fs'
import { args, commit, readAlmanac, readJsonl, type Change, type Doc } from './lib/almanac.ts'

const { rest, flags } = args()
const [mode, file] = rest
if (!mode || !file || !['queue', 'apply'].includes(mode)) { console.error('Usage: node scripts/career-new.ts queue|apply <file>'); process.exit(2) }
const almanac = readAlmanac()
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const byName = new Map<string, string>()
for (const [id, c] of almanac.clubs) byName.set(norm(c.name ?? ''), id)

if (mode === 'queue') {
  const i = process.argv.indexOf('--only')
  const only = new Set(fs.readFileSync(process.argv[i + 1], 'utf8').split('\n').map((s) => s.trim()).filter(Boolean))
  const lines: string[] = []
  for (const id of only) {
    const p = almanac.people.get(id)
    if (!p || p.player?.career?.length) continue
    const club = p.player?.mainClub ? almanac.clubs.get(p.player.mainClub)?.name ?? p.player.mainClub : '?'
    const who = `${p.name?.full ?? p.name?.known ?? id}${p.name?.known && p.name.known !== p.name.full ? ` (known as ${p.name.known}` : ' ('}, born ${p.born ?? '?'}, ${p.nationality ?? '?'}, prime about ${p.player?.primeYear ?? '?'} at ${club})`
    lines.push(JSON.stringify({
      key: `careernew:${id}:0`,
      search: `Club career of the footballer ${who}: every club and the seasons he played there, with league appearances and league goals where stated (Wikipedia in any language, Transfermarkt, national federation, club or historical football sites).`,
      judge: `From the evidence, list the club career of the footballer ${who}. One row per club and season (or per club when only a span of years is given: then one row for the first year of the span only if no per-season data exists). Use the season as a four-digit year, or "YYYY/YY" for seasons spanning two years. Give league appearances and league goals only when stated for that club and season, else null. League only. A club must be named in the evidence; never invent or infer clubs or seasons. If the evidence names no club career, return an empty list. Reply only JSON: {"rows":[{"season":"1955","club":"name","apps":n or null,"goals":n or null}]}.`,
    }))
  }
  fs.writeFileSync(file, lines.join('\n') + '\n')
  console.log(`${lines.length} queries`)
} else {
  const changes: Change[] = []
  let rows = 0
  for (const l of readJsonl(file) as { key: string; answer?: { rows?: Doc[] } }[]) {
    const id = l.key.split(':')[1]
    const p = almanac.people.get(id)
    if (!p || p.player?.career?.length) continue
    const seen = new Set<string>()
    const out: Doc[] = []
    for (const r of l.answer?.rows ?? []) {
      if (typeof r?.season !== 'string' || !/^\d{4}(\/\d{2})?$/.test(r.season) || typeof r.club !== 'string' || !r.club.trim()) continue
      const key = `${r.season}|${norm(r.club)}`
      if (seen.has(key)) continue
      seen.add(key)
      const cid = byName.get(norm(r.club))
      const row: Doc = { season: r.season, ...(cid ? { club: cid } : { clubName: r.club.trim() }) }
      if (Number.isInteger(r.apps) && r.apps >= 1 && r.apps <= 70) {
        row.apps = r.apps
        if (Number.isInteger(r.goals) && r.goals >= 0 && r.goals <= r.apps * 3 + 3) row.goals = r.goals
      }
      out.push(row)
    }
    // A single season only restates the player's prime club; a career needs at least two different seasons.
    if (new Set(out.map((r) => r.season)).size < 2) { console.log(`NONE ${id}`); continue }
    out.sort((a, b) => a.season.localeCompare(b.season))
    const doc = structuredClone(p)
    doc.player.career = out
    changes.push({ kind: 'person', id, doc })
    rows += out.length
    console.log(`${flags.has('apply') ? 'WRITE' : 'WOULD WRITE'} ${id}: ${out.length} rows, ${out.filter((r) => r.apps !== undefined).length} with apps`)
  }
  console.log(`${changes.length} people, ${rows} rows`)
  if (!flags.has('apply')) { console.log('Nothing written: rerun with --apply.'); process.exit(0) }
  process.exit((await commit(changes)) ? 0 : 1)
}
