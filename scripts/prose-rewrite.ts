// Rewrites the `playingStyle` / `careerSummary` texts the audit flagged, from the player's own record only (position,
// line, prime year, career rows, nationality, strongest and weakest attributes). Each answer is checked by machine
// (length, one sentence for the career, only years of the record, the audit's rules) and goes to a staging file to be read.
// Usage: node scripts/prose-rewrite.ts propose [--findings f] [--out f] [--keep earlier.jsonl: its accepted styles are carried over] [--limit N] [--concurrency N]
//        node scripts/prose-rewrite.ts apply <accepted.jsonl> [--apply]
// Needs OPENROUTER_API_KEY (the experiments key); model anthropic/claude-haiku-4.5.
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, appendJsonl, commit, countries, readAlmanac, readJsonl, type Change, type Doc } from './lib/almanac.ts'
import { askObject, requireKey } from './lib/openrouter.ts'
import { audit } from './prose-audit.ts'

requireKey()
const MODEL = 'anthropic/claude-haiku-4.5'
const { flags, rest } = args()
const [cmd] = rest
const almanac = readAlmanac()
const { nameOf } = countries()

function record(id: string, d: Doc): string {
  const p = d.player
  const rows = (p.career ?? []) as Doc[]
  const stints: { name: string; from: number; to: number; apps: number }[] = []
  for (const r of rows) {
    const name = r.club ? almanac.clubs.get(r.club)?.name ?? r.club : r.clubName
    const y = Number(String(r.season).slice(0, 4))
    const last = stints[stints.length - 1]
    if (last && last.name === name) { last.to = y; last.apps += r.apps ?? 0 } else stints.push({ name, from: y, to: y, apps: r.apps ?? 0 })
  }
  const flat: [string, number][] = []
  for (const group of Object.values(p.attributes ?? {})) for (const [k, v] of Object.entries(group as Doc)) flat.push([k, v as number])
  flat.sort((a, b) => b[1] - a[1])
  const label = (l: [string, number][]) => l.map(([k]) => k).join(', ')
  const clubs = stints.map((s) => `${s.name} ${s.from}-${s.to + 1} (${s.apps} apps)`).join('; ')
  return [
    `Name: ${d.name.known}`, `Born: ${String(d.born).slice(0, 4)}`, `Nationality: ${nameOf.get(d.nationality) ?? d.nationality}`,
    `Position: ${p.mainPosition} (${p.role})`, `Prime year: ${p.primeYear}`, `Main club: ${almanac.clubs.get(p.mainClub)?.name ?? p.mainClub}`,
    `Career clubs: ${clubs || 'none recorded'}`, `Strongest: ${label(flat.slice(0, 3))}`, `Weakest: ${label(flat.slice(-3))}`,
  ].join('\n')
}

const SENT = (t: string) => t.replace(/\b(?:\d|[IVX]+|[A-Z]|St|Jr|Sr|Dr|Mr|FC|AC|SC|CF)\./g, '').split(/[.!?]\s+(?=[A-ZÀ-Ý])/).length
function check(id: string, d: Doc, field: string, text: string, minimal = false): string | null {
  if (!text || text.length > (minimal ? Math.max(280, String(d.player[field]).length + 40) : 280)) return 'empty or over the length'
  if (field === 'careerSummary' && !minimal && SENT(text) !== 1) return 'not one sentence'
  if (minimal && text === d.player[field]) return 'unchanged'
  if (/\bwas known\b|\bhad been\b/.test(text) && field === 'playingStyle') return 'style not in present tense'
  const claim = text.match(/\b(prolific|elite|renowned|decades?|consistent(?:ly)?|legend\w*|iconic|famous|world-class|champion\w*|captain\w*|caps?|honou?rs?|trophies|titles?)\b/i)
  if (claim && !(minimal && String(d.player[field]).toLowerCase().includes(claim[1].toLowerCase()))) return `claim not in the record: ${claim[1]}`
  const doc = structuredClone(d); doc.player[field] = text
  const mini = { ...almanac, people: new Map([[id, doc]]) }
  const bad = audit(mini, new Set([id])).filter((f) => f.field === field)
  if (bad.length) return `audit: ${bad.map((b) => `${b.kind} ${b.words}`).join(', ')}`
  const years = new Set<number>()
  for (const r of d.player.career ?? []) { const y = Number(String(r.season).slice(0, 4)); years.add(y); years.add(y + 1) }
  years.add(d.player.primeYear)
  for (const r of d.player.career ?? []) for (const y of (String(r.club ?? '') + ' ' + String(r.clubName ?? '')).match(/\d{4}/g) ?? []) years.add(Number(y))
  for (const y of String(d.player.mainClub ?? '').match(/\d{4}/g) ?? []) years.add(Number(y))
  for (const m of text.matchAll(/\b(1[89]\d\d|20[0-3]\d)\b/g)) if (!years.has(Number(m[1]))) return `year ${m[1]} not in the record`
  for (const m of text.matchAll(/\b(1[89]\d0|20[0-3]0)s\b/g)) {
    const lo = Math.min(...years), hi = Math.max(...years); const y = Number(m[1])
    if (y + 9 < lo || y > hi) return `decade ${m[0]} outside the record`
  }
  return null
}

async function propose(): Promise<void> {
  const fin = String(flags.get('findings') ?? path.join(OUT, 'open', 'prose-findings.jsonl'))
  const out = String(flags.get('out') ?? path.join(OUT, 'open', 'prose-rewrites.jsonl'))
  const done = new Set(readJsonl(out).map((r) => `${r.id}|${r.field}`))
  const keep = flags.get('keep') ? readJsonl(String(flags.get('keep'))).filter((r) => r.text && r.field === 'playingStyle') : []
  for (const r of keep) { done.add(`${r.id}|${r.field}`); appendJsonl(out, r) }
  const todo = new Map<string, Set<string>>()
  const why = new Map<string, string[]>()
  for (const f of readJsonl(fin)) { why.set(f.id + '|' + f.field, [...(why.get(f.id + '|' + f.field) ?? []), `${f.kind}: ${f.words} (${f.contradicts})`]) }
  for (const f of readJsonl(fin)) { if (!todo.has(f.id)) todo.set(f.id, new Set()); todo.get(f.id)!.add(f.field) }
  let jobs = [...todo].flatMap(([id, fields]) => [...fields].map((field) => ({ id, field }))).filter((j) => !done.has(`${j.id}|${j.field}`))
  if (Number(flags.get('limit'))) jobs = jobs.slice(0, Number(flags.get('limit')))
  console.log(`${jobs.length} texts to rewrite`)
  const conc = Number(flags.get('concurrency') ?? 6)
  let i = 0, ok = 0, fail = 0
  const worker = async () => {
    for (;;) {
      const j = jobs[i++]; if (!j) return
      const d = almanac.people.get(j.id)!
      const minimal = flags.has('minimal')
      const ask = minimal
        ? `The current ${j.field} is: "${d.player[j.field]}"\nThe record contradicts it here: ${(why.get(j.id + '|' + j.field) ?? []).join('; ')}.\nReturn the same text with ONLY the faulty part corrected so that it agrees with the record: keep every other word, the tense and the length. Do not add clubs, years or claims that the record does not show; if a return to a club is wrong, say what the record shows instead or drop that clause.`
        : j.field === 'playingStyle'
        ? 'Write the playingStyle: one sentence of at most 240 characters, in the present tense, saying how this player plays (role and the traits his strongest attributes show). Name no club, no year, no country other than his own nationality.'
        : 'Write the careerSummary: exactly one sentence of at most 240 characters, past tense, on his career arc. Name at most three clubs, only from the list; years only from the list.'
      let reason = ''
      for (let attempt = 0; attempt < 3; attempt++) {
        const prompt = `${ask}\nUse ONLY the record below. Add nothing you do not read there: no honours, no number of years, no caps, no vague time spans such as "over a decade".${reason ? `\nYour last answer was refused: ${reason}.` : ''}\n\n${record(j.id, d)}\n\nReturn JSON: {"text":"..."}. No markdown.`
        const a = await askObject(prompt, { model: MODEL, temperature: 0.3, maxTokens: 300 })
        const text = String(a?.text ?? '').trim()
        const bad = a ? check(j.id, d, j.field, text, minimal) : 'no answer'
        if (!bad) { appendJsonl(out, { id: j.id, field: j.field, before: d.player[j.field], text }); ok++; break }
        reason = bad
        if (attempt === 2) { appendJsonl(out, { id: j.id, field: j.field, before: d.player[j.field], text: null, refused: bad }); fail++ }
      }
      if ((ok + fail) % 100 === 0) console.log(`  ${ok} ok, ${fail} refused`)
    }
  }
  await Promise.all(Array.from({ length: conc }, worker))
  console.log(`done: ${ok} ok, ${fail} refused`)
}

async function apply(): Promise<void> {
  const file = rest[1]
  const rows = readJsonl(file).filter((r) => r.text)
  const changes: Change[] = []
  const byId = new Map<string, Doc>()
  for (const r of rows) {
    const d = byId.get(r.id) ?? structuredClone(almanac.people.get(r.id)!)
    d.player[r.field] = r.text
    byId.set(r.id, d)
  }
  for (const [id, doc] of byId) changes.push({ kind: 'person', id, doc })
  console.log(`${rows.length} texts of ${changes.length} players`)
  if (!flags.has('apply')) { console.log('dry run; pass --apply'); return }
  console.log(await commit(changes) ? 'written, built and validated' : 'refused')
}

if (cmd === 'propose') await propose()
else if (cmd === 'apply') await apply()
else { console.error('Usage: propose | apply <file> [--apply]'); process.exit(2) }
