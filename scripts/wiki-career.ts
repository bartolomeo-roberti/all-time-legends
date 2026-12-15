// Reads league appearances and goals for the empty career rows of each player from the player's Wikipedia page
// (saved as wikitext in a folder, one <person id>.txt each). The page's season-by-season club table is the source; the
// infobox club totals count only for a spell that is exactly one season. Haiku reads the table; a figure is kept only
// when it appears as a number in the text it was read from. Writes one JSON line per person to <out.jsonl>, resumable.
// Usage: node scripts/wiki-career.ts <pages-dir> <out.jsonl> [--concurrency N]
import fs from 'node:fs'
import path from 'node:path'
import { args, readAlmanac } from './lib/almanac.ts'
import { ask, requireKey } from './lib/openrouter.ts'
import { parseJsonObject } from './lib/llm-json.ts'

const HAIKU = 'anthropic/claude-haiku-4.5'
const { flags, rest } = args()
if (rest.length < 2) { console.error('Usage: node scripts/wiki-career.ts <pages-dir> <out.jsonl> [--concurrency N]'); process.exit(2) }
const [dir, outFile] = rest
requireKey()
const almanac = readAlmanac()
const done = new Set(fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).id) : [])

/** The infobox senior-career lines and the career statistics section of a page. */
function relevant(text: string): string {
  const info = text.split('\n').filter((l) => /^\|\s*(years|clubs|caps|goals|totalcaps|totalgoals)\d*\s*=/.test(l)).join('\n')
  const m = text.match(/\n==\s*(Career statistics|Statistics|Club statistics)\s*==[\s\S]*?(?=\n==[^=]|$)/i)
  return `INFOBOX\n${info}\n\nSTATISTICS SECTION\n${(m?.[0] ?? '').slice(0, 14000)}`
}

const ids = fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).map((f) => f.slice(0, -4)).filter((id) => !done.has(id))
const conc = Math.max(1, Number(flags.get('concurrency')) || 8)
let next = 0, n = 0
async function worker(): Promise<void> {
  while (next < ids.length) {
    const id = ids[next++]
    const p = almanac.people.get(id)
    if (!p) continue
    const career = p.player?.career ?? []
    const missing = career.map((r: any, i: number) => ({ r, i })).filter(({ r }: any) => r.apps === undefined)
    if (!missing.length) continue
    const text = relevant(fs.readFileSync(path.join(dir, `${id}.txt`), 'utf8'))
    const clubName = (c: string): string => almanac.clubs.get(c)?.name ?? c
    const rows = missing.map(({ r, i }: any) => `${i}: ${r.season} ${clubName(r.club)}`).join('\n')
    const prompt = `Wikipedia wikitext of the footballer ${p.name.full ?? p.name.known} (born ${p.born}).\n\n${text}\n\nFor each numbered row below (season, club) give the LEAGUE appearances and league goals, taken from the season-by-season club table of the text above. League only: no cups, no continental games, no national team. Use a row's figures only when the table gives a league line for that club and that season; the club name may be spelled differently. Where the table has no such row, use the infobox only if a spell there covers exactly that one season at that club. Never estimate, never split a multi-season total, never copy a figure from another season. Otherwise null.\nRows:\n${rows}\nReply only JSON: {"rows":{"<row number>":{"apps":n or null,"goals":n or null}}}`
    const content = await ask(prompt, { model: HAIKU, temperature: 0.1, maxTokens: 2500 })
    const answer = content ? parseJsonObject(content) : null
    const out: Record<string, { apps: number; goals?: number }> = {}
    const nums = new Set(text.match(/\d+/g))
    for (const [k, v] of Object.entries((answer?.rows ?? {}) as Record<string, any>)) {
      if (!v || typeof v.apps !== 'number' || !nums.has(String(v.apps))) continue
      const fix: { apps: number; goals?: number } = { apps: v.apps }
      if (typeof v.goals === 'number' && nums.has(String(v.goals))) fix.goals = v.goals
      out[k] = fix
    }
    fs.appendFileSync(outFile, JSON.stringify({ id, asked: missing.length, rows: out }) + '\n')
    if (++n % 50 === 0) console.log(`${n} pages read`)
  }
}
await Promise.all(Array.from({ length: conc }, worker))
console.log(`done, ${n} pages read`)
