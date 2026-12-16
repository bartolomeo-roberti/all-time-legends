// Second reading of the coaches at mentality 2 or 4: against the whole Wikipedia page, is the level 2 or 4 right, or does the
// page describe a balanced approach (3)? Writes proposals to <out.jsonl>; `apply <out.jsonl> [--apply]` moves the ones that
// name a sentence of the page, with that sentence as the new source row.
// Usage: node scripts/coach-mentality-review.ts review <out.jsonl> | apply <out.jsonl> [--apply]
import fs from 'node:fs'
import { args, commit, readAlmanac, readJsonl, sleep, type Change } from './lib/almanac.ts'
import { ask, requireKey } from './lib/openrouter.ts'
import { parseJsonObject } from './lib/llm-json.ts'

const { rest, flags } = args()
const [mode, file] = rest
const almanac = readAlmanac()
const UA = 'almanac-research-scripts/1.0 (football almanac)'
const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
async function page(url: string): Promise<string | null> {
  const title = decodeURIComponent(url.split('/wiki/')[1] ?? '').replace(/_/g, ' ')
  for (let i = 0; i < 5; i++) {
    const res = await fetch(`https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=${encodeURIComponent(title)}`, { headers: { 'User-Agent': UA } })
    if (res.status === 429) { await sleep((Number(res.headers.get('retry-after')) || 10) * 1000); continue }
    if (!res.ok) return null
    return (Object.values(((await res.json()) as any).query?.pages ?? {}) as any[])[0]?.extract ?? null
  }
  return null
}
if (mode === 'review') {
  requireKey()
  const levels = String(flags.get('levels') ?? '2,4').split(',').map(Number)
  const done = new Set(fs.existsSync(file) ? readJsonl(file).map((r: any) => r.id) : [])
  const todo = [...almanac.people].filter(([id, p]) => levels.includes(p.coach?.characteristics?.mentality) && !done.has(id))
  let next = 0
  async function worker() {
    while (next < todo.length) {
      const [id, p] = todo[next++]
      const level = p.coach.characteristics.mentality
      const url = (p.sources ?? []).find((s: any) => s.type === 'wikipedia')?.reference
      const text = url ? await page(url) : null
      await sleep(400)
      let rec: any = { id, level, move: false }
      if (text) {
        const prompt = `Wikipedia article text about the football coach ${p.name?.full ?? p.name?.known}:\n\n${text.slice(0, 24000)}\n\nHis attacking tendency is recorded as ${level} on a 1 to 5 scale (1 very defensive, 2 defensive, 3 balanced, 4 attacking, 5 very attacking). Read the whole article. Is ${level} too extreme? Answer yes unless the article describes his teams, as a defining and lasting trait, as ${level === 5 ? 'extremely attacking (all-out attack, total football, the most attacking teams of their time)' : 'extremely defensive (deep defence, very few men forward, ultra-defensive football)'}; a team that was attacking or defensive but also solid or pragmatic, or a style that changed, is not extreme. If yes, give the level (${level === 5 ? '4 or 3' : '2 or 3'}) the article supports and quote one sentence exactly as written in the article that is about his teams' approach. Reply only JSON: {"balanced": true or false, "level": n or null, "quote": "exact sentence" or null}.`
        const content = await ask(prompt, { model: 'anthropic/claude-haiku-4.5', temperature: 0, maxTokens: 400 })
        if (!content) { console.error(`${id}: no answer, not recorded`); continue }
        const a = parseJsonObject(content)
        const to = Number.isInteger(a?.level) ? a.level : 3
        if (a?.balanced === true && typeof a.quote === 'string' && norm(text).includes(norm(a.quote)) && Math.abs(to - level) >= 1 && Math.abs(to - 3) < Math.abs(level - 3)) rec = { ...rec, move: true, to, quote: norm(a.quote), page: url }
      }
      fs.appendFileSync(file, JSON.stringify(rec) + '\n')
    }
  }
  await Promise.all(Array.from({ length: 2 }, worker))
  const all = readJsonl(file)
  console.log(`${all.filter((r: any) => r.move).length} of ${all.length} move to 3`)
} else if (mode === 'apply') {
  const changes: Change[] = []
  for (const r of readJsonl(file).filter((x: any) => x.move) as any[]) {
    const p = almanac.people.get(r.id)!
    p.coach.characteristics.mentality = r.to ?? 3
    const list = p.extensions.footballReborn.coach.characteristics as any[]
    const row = list.find((x) => x.kind === 'mentality')
    if (row) { row.quote = r.quote; row.source = r.page } else list.push({ kind: 'mentality', source: r.page, quote: r.quote })
    changes.push({ kind: 'person', id: r.id, doc: p })
  }
  console.log(`${changes.length} coaches`)
  if (flags.has('apply')) process.exit((await commit(changes)) ? 0 : 1)
}
