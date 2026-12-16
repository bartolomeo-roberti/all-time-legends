// Offensive tendency of a coach (Football Reborn's `mentality`, 1 very defensive to 5 very attacking), from the coach's English
// Wikipedia page. A level is kept only when the page says it of the coach and the quote is a sentence of the page.
// Usage: node scripts/coach-mentality.ts extract <out.jsonl> [--concurrency N]
import fs from 'node:fs'
import { args, readAlmanac, sleep } from './lib/almanac.ts'
import { ask, requireKey } from './lib/openrouter.ts'
import { parseJsonObject } from './lib/llm-json.ts'

const { rest, flags } = args()
const [mode, outFile] = rest
if (mode !== 'extract' || !outFile) { console.error('Usage: node scripts/coach-mentality.ts extract <out.jsonl>'); process.exit(2) }
requireKey()
const almanac = readAlmanac()
const done = new Set(fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).id) : [])
const UA = 'almanac-research-scripts/1.0 (football almanac)'
const HAIKU = 'anthropic/claude-haiku-4.5'

async function page(url: string): Promise<string | null> {
  const title = decodeURIComponent(url.split('/wiki/')[1] ?? '').replace(/_/g, ' ')
  if (!title) return null
  let res: Response | undefined
  for (let attempt = 0; attempt < 5; attempt++) {
    res = await fetch(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=${encodeURIComponent(title)}`, { headers: { 'User-Agent': UA } })
    if (res.status !== 429) break
    await sleep((Number(res.headers.get('retry-after')) || 10) * 1000)
  }
  if (!res?.ok) return null
  const pages = Object.values(((await res.json()) as any).query?.pages ?? {}) as any[]
  return pages[0]?.extract ?? null
}

const todo = [...almanac.people].filter(([id, p]) => p.coach && !done.has(id)).map(([id, p]) => ({ id, p, url: [...(p.sources ?? []), ...(p.extensions?.footballReborn?.coach?.sources ?? [])].find((s: any) => s.type === 'wikipedia')?.reference as string | undefined }))
const conc = Math.max(1, Number(flags.get('concurrency')) || 6)
let next = 0, n = 0
async function worker(): Promise<void> {
  while (next < todo.length) {
    const { id, p, url } = todo[next++]
    let text: string | null = null
    try { text = url ? await page(url) : null } catch { text = null }
    await sleep(400)
    let rec: Record<string, unknown> = { id, page: url ?? null }
    if (text) {
      const prompt = `Wikipedia article text about the football coach ${p.name?.full ?? p.name?.known} (born ${p.born}):\n\n${text.slice(0, 24000)}\n\nDoes the article state how attacking or defensive the teams he coached played, or his approach to the game (offensive football, defensive, catenaccio, counter-attacking, pragmatic, possession and attack)? Give mentality on a 1 to 5 scale: 1 very defensive, 2 defensive, 3 balanced, 4 attacking, 5 very attacking. Only when the article says it of this coach's teams or style; never from his results, nationality or era. Quote one sentence exactly as written in the article that states it. Reply only JSON: {"mentality": n or null, "quote": "exact sentence" or null}.`
      const content = await ask(prompt, { model: HAIKU, temperature: 0.1, maxTokens: 400 })
      const a = content ? parseJsonObject(content) : null
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
      if (a && Number.isInteger(a.mentality) && a.mentality >= 1 && a.mentality <= 5 && typeof a.quote === 'string' && norm(text).includes(norm(a.quote))) rec = { ...rec, mentality: a.mentality, quote: norm(a.quote) }
      else rec = { ...rec, mentality: null }
    } else rec = { ...rec, mentality: null, note: 'no page text' }
    fs.appendFileSync(outFile, JSON.stringify(rec) + '\n')
    if (++n % 50 === 0) console.log(`${n} read`)
  }
}
await Promise.all(Array.from({ length: conc }, worker))
console.log(`done, ${n} read`)
