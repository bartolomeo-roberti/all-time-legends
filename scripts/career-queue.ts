// Builds a review queue for the career rows that still have no league appearances, and folds the answers back into
// scripts/out/open/career-fixes.json (the file apply-career.ts reads).
// Usage: node scripts/career-queue.ts queue <queue.jsonl> [--skip <earlier-queue.jsonl>]
//        (queue also takes --only <file with one person id a line>)
//        node scripts/career-queue.ts collect <out.jsonl>   (a figure is kept only when the judge gave a number)
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, readAlmanac, readJsonl, type Doc } from './lib/almanac.ts'

const CHUNK = 40
const { rest } = args()
const [mode, file] = rest
if (!mode || !file || !['queue', 'collect'].includes(mode)) { console.error('Usage: node scripts/career-queue.ts queue|collect <file>'); process.exit(2) }
const almanac = readAlmanac()
const open = path.join(OUT, 'open')

if (mode === 'queue') {
  const skipIdx = process.argv.indexOf('--skip')
  const skipped = new Set<string>()
  if (skipIdx > 0) for (const l of readJsonl(process.argv[skipIdx + 1]) as { key: string }[]) skipped.add(l.key.split(':')[1])
  const onlyIdx = process.argv.indexOf('--only')
  const only = onlyIdx > 0 ? new Set(fs.readFileSync(process.argv[onlyIdx + 1], 'utf8').split('\n').map(s => s.trim()).filter(Boolean)) : undefined
  const lines: string[] = []
  for (const [id, p] of almanac.people) {
    if (skipped.has(id)) continue
    if (only && !only.has(id)) continue
    const career: Doc[] | undefined = Array.isArray(p.player?.career) ? p.player.career : undefined
    if (!career) continue
    const empty = career.map((r, i) => ({ r, i })).filter(({ r }) => r.apps === undefined)
    if (!empty.length) continue
    const who = `${p.name?.full ?? p.name?.known ?? id}${p.name?.known && p.name.known !== p.name.full ? ` (known as ${p.name.known}, born ${p.born ?? '?'}, ${p.nationality ?? '?'})` : ` (born ${p.born ?? '?'}, ${p.nationality ?? '?'})`}`
    for (let c = 0; c * CHUNK < empty.length; c++) {
      const part = empty.slice(c * CHUNK, (c + 1) * CHUNK)
      const rowsText = part.map(({ r, i }) => `${i}: ${r.season} ${r.club ? (almanac.clubs.get(r.club)?.name ?? r.club) : (r.clubName ?? '?')}`).join('\n')
      lines.push(JSON.stringify({
        key: `career3:${id}:${c}`,
        search: `Season-by-season career statistics of the footballer ${who}: for each season and club, league appearances and league goals (Wikipedia, Transfermarkt, FBref, national federation or club sites). Seasons wanted:\n${rowsText}`,
        judge: `From the evidence, give league appearances and league goals of the footballer ${who} for each numbered row below (season and club). League only: no cups, no European games, no national team, no friendlies. Count a row only when the evidence states the figure for that club and that season; otherwise null. Never estimate, never split a total across seasons. Rows:\n${rowsText}\nReply only JSON: {"rows":{"<row number>":{"apps":n or null,"goals":n or null}}}.`,
      }))
    }
  }
  fs.writeFileSync(file, lines.join('\n') + '\n')
  console.log(`${lines.length} queries`)
} else {
  const byId = new Map<string, Record<string, { apps: number; goals?: number }>>()
  for (const l of readJsonl(file) as { key: string; answer?: { rows?: Record<string, { apps: unknown; goals: unknown }> } }[]) {
    const id = l.key.split(':')[1]
    const p = almanac.people.get(id)
    for (const [i, v] of Object.entries(l.answer?.rows ?? {})) {
      if (!Number.isInteger(v?.apps) || (v.apps as number) < 0 || (v.apps as number) > 70) continue
      if (p?.player?.career?.[Number(i)]?.apps !== undefined) continue
      const row: { apps: number; goals?: number } = { apps: v.apps as number }
      if (Number.isInteger(v.goals) && (v.goals as number) >= 0 && (v.goals as number) <= (v.apps as number) * 3 + 3) row.goals = v.goals as number
      if (!byId.has(id)) byId.set(id, {})
      byId.get(id)![i] = row
    }
  }
  const out = [...byId].map(([id, rows]) => ({ id, rows }))
  fs.writeFileSync(path.join(open, 'career-fixes.json'), JSON.stringify(out))
  console.log(`${out.length} players, ${out.reduce((n, o) => n + Object.keys(o.rows).length, 0)} rows`)
}
