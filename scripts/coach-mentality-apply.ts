// Second look at the levels coach-mentality.ts proposed, then the write.
// verify: Haiku sees only the coach's name and the quote and says whether the sentence, read alone, tells how attacking or
//   defensive his teams played, and which level (1 very defensive .. 5 very attacking). Kept only when it agrees with the proposal.
// apply: writes coach.characteristics.mentality and the source row `mentality` (page + quote), formatVersion 1.1 in the manifest.
// Usage: node scripts/coach-mentality-apply.ts verify <in.jsonl> <out.jsonl>
//        node scripts/coach-mentality-apply.ts apply <verified.jsonl> [--apply]
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, args, commit, loadStandard, readAlmanac, readJsonl, type Change } from './lib/almanac.ts'
import { ask, requireKey } from './lib/openrouter.ts'
import { parseJsonObject } from './lib/llm-json.ts'

const { rest, flags } = args()
const [mode, inFile, outFile] = rest
const almanac = readAlmanac()
if (mode === 'verify') {
  requireKey()
  const rows = readJsonl(inFile).filter((r: any) => r.mentality)
  const done = new Set(fs.existsSync(outFile) ? readJsonl(outFile).map((r: any) => r.id) : [])
  let next = 0
  const todo = rows.filter((r: any) => !done.has(r.id))
  async function worker() {
    while (next < todo.length) {
      const r: any = todo[next++]
      const p = almanac.people.get(r.id)
      const prompt = `Football coach ${p?.name?.full ?? p?.name?.known}. A sentence from his Wikipedia article:\n"${r.quote}"\n\nRead this sentence alone. Does it state how attacking or how defensive the teams he coached played (offensive football, attacking style, defensive, catenaccio, counter-attacking, pragmatic, high pressing and possession)? A sentence about results, titles, a formation's numbers only, discipline, hard or physical play, or one that is not clearly about his teams' attacking or defensive approach does not count. If it does, give the level: 1 very defensive, 2 defensive, 3 balanced (both said), 4 attacking, 5 very attacking. Reply only JSON: {"says": true or false, "level": n or null}.`
      const content = await ask(prompt, { model: 'anthropic/claude-haiku-4.5', temperature: 0, maxTokens: 120 })
      const a = content ? parseJsonObject(content) : null
      const dir = (n: number) => (n <= 2 ? 'D' : n === 3 ? 'M' : 'A')
      const ok = !!a?.says && Number.isInteger(a.level) && dir(a.level) === dir(r.mentality)
      fs.appendFileSync(outFile, JSON.stringify({ ...r, verified: ok, mentality: ok ? a.level : r.mentality, judge: a?.level ?? null }) + '\n')
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  const all = readJsonl(outFile)
  console.log(`${all.filter((r: any) => r.verified).length} of ${all.length} kept`)
} else if (mode === 'apply') {
  const rows = readJsonl(inFile).filter((r: any) => r.verified)
  const changes: Change[] = []
  for (const r of rows as any[]) {
    const p = almanac.people.get(r.id)
    if (!p?.coach) continue
    ;(p.coach.characteristics ??= {}).mentality = r.mentality
    const ch = ((p.extensions ??= {}).footballReborn ??= {})
    const coach = (ch.coach ??= {})
    const cc = (coach.characteristics ??= [])
    const source = (p.sources ?? []).find((s: any) => s.type === 'wikipedia')?.reference ?? r.page
    const list = Array.isArray(cc) ? cc : []
    if (!Array.isArray(cc)) throw new Error(`${r.id}: extensions characteristics is not a list`)
    if (!list.some((x: any) => x.kind === 'mentality')) list.push({ kind: 'mentality', source, quote: r.quote })
    changes.push({ kind: 'person', id: r.id, doc: p })
  }
  console.log(`${changes.length} coaches`)
  if (flags.has('apply')) {
    const mf = path.join(ROOT, 'manifest.json')
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'))
    const std = await loadStandard()
    m.formatVersion = '1.1'
    std.writeIfChanged(mf, std.serialize('manifest', m))
    process.exit((await commit(changes)) ? 0 : 1)
  }
}
