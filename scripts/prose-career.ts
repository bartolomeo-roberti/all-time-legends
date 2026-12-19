// Regenerates the `careerSummary` of players whose text the audit flags (kind `last` by default) with DeepSeek Flash,
// called straight on OpenRouter. The only source given to the model is the player's own record: every stint with its
// seasons, appearances and goals, the main club, the prime year, the honours and the national team. Each answer is checked
// by machine against that record (clubs, order, last club, years, numbers) and goes to a staging file to be read.
// `revise` (M-PROSE-6) does not write from nothing: it gives the model the OLD text, the record, and the Wikidata description
// and Wikipedia introduction of the player (scripts/prose-wiki.ts), and asks for the smallest edit that makes the text true.
// Usage: node scripts/prose-career.ts propose [--findings f] [--kind last] [--out f] [--limit N] [--offset N] [--concurrency N]
//        node scripts/prose-career.ts revise [--findings f] [--kind last] [--out f] [--limit N] [--offset N] [--concurrency N] [--ids a,b] [--max-tokens N]
//        node scripts/prose-career.ts apply <accepted.jsonl> [--apply]
// Needs OPENROUTER_API_KEY (the experiments key).
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, appendJsonl, commit, countries, readAlmanac, readJsonl, type Change, type Doc } from './lib/almanac.ts'
import { parseJsonObject } from './lib/llm-json.ts'
import { audit } from './prose-audit.ts'

export const MODEL = 'deepseek/deepseek-v4.1-flash-1214'
const { flags, rest } = args()
const [cmd] = rest
const almanac = readAlmanac()
const { nameOf } = countries()

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const MINOR = new Set(['f', 'c', 'fc', 'ii', 'iii', 'b', 'c', 'u17', 'u18', 'u19', 'u20', 'u21', 'u23', 'under', '21s', '23s', 'academy', 'youth', 'reserves', 'juniors', 'and', 's', 'a', 'team', 'jong', 'sad'])

/** Rows of the career that a scraper left in as a club name but are footnotes. */
const NOT_A_CLUB = /\blast update\b|\bincludes appearances\b/i

interface Stint { key: string; name: string; phrases: string[]; first: string; last: string; apps: number; goals: number }

/** The player's stints: contiguous rows of one club, reserve and youth rows folded into their club. */
function stintsOf(d: Doc): Stint[] {
  const own = new Map<string, { name: string; phrases: string[] }>()
  const rows = ((d.player.career ?? []) as Doc[]).filter((r) => r.club || !NOT_A_CLUB.test(String(r.clubName)))
  for (const r of rows) if (r.club) {
    const c = almanac.clubs.get(r.club); if (!c) continue
    own.set(r.club, { name: c.name, phrases: [c.name, c.fullName].filter(Boolean).map((x: string) => fold(x)) })
  }
  const keyOf = (r: Doc): { key: string; name: string; phrases: string[] } => {
    if (r.club) { const o = own.get(r.club); return { key: r.club, name: o?.name ?? r.club, phrases: o?.phrases ?? [fold(r.club)] } }
    const f = fold(r.clubName)
    for (const [id, o] of own) for (const p of o.phrases) {
      const a = f.startsWith(p) ? f.slice(p.length) : p.startsWith(f) ? p.slice(f.length) : null
      if (a !== null && a.split(' ').filter(Boolean).every((t) => MINOR.has(t))) return { key: id, name: o.name, phrases: o.phrases }
    }
    return { key: 'n:' + f, name: r.clubName, phrases: [f] }
  }
  const out: Stint[] = []
  for (const r of rows) {
    const k = keyOf(r); const last = out[out.length - 1]
    if (last && last.key === k.key) { last.last = String(r.season); last.apps += r.apps ?? 0; last.goals += r.goals ?? 0 }
    else out.push({ ...k, first: String(r.season), last: String(r.season), apps: r.apps ?? 0, goals: r.goals ?? 0 })
  }
  return out
}

function record(id: string, d: Doc, stints: Stint[]): string {
  const p = d.player
  const seasons = (s: Stint) => (s.first === s.last ? s.first : `${s.first} to ${s.last}`)
  const clubs = stints.map((s, i) => `${i + 1}. ${s.name}: ${seasons(s)} (${s.apps} apps, ${s.goals} goals)`).join('\n')
  const honours = ((p.honours ?? []) as Doc[]).slice(0, 14).map((h) => `${h.competition} ${h.season} (${almanac.clubs.get(h.team)?.name ?? h.team})`).join('; ')
  const nt = ((p.nationalTeam ?? []) as Doc[])
  const caps = nt.reduce((n, r) => n + (r.caps ?? 0), 0), ntGoals = nt.reduce((n, r) => n + (r.goals ?? 0), 0)
  return [
    `NAME: ${d.name.known}`, `BORN: ${String(d.born).slice(0, 4)}`, `NATIONALITY: ${nameOf.get(d.nationality) ?? d.nationality}`,
    `POSITION: ${p.mainPosition} (${p.role})`, `PRIME YEAR: ${p.primeYear}`, `MAIN CLUB: ${almanac.clubs.get(p.mainClub)?.name ?? p.mainClub}`,
    `CLUBS, in chronological order, with the seasons played:\n${clubs}`,
    `FINAL CLUB: ${stints[stints.length - 1].name} (last season ${stints[stints.length - 1].last})`,
    `HONOURS: ${honours || 'none recorded'}`,
    `NATIONAL TEAM: ${nt.length ? `${nameOf.get(nt[0].team) ?? nt[0].team}, ${caps} caps, ${ntGoals} goals` : 'none recorded'}`,
  ].join('\n')
}

const INSTRUCTIONS = `You write the careerSummary of one football player for an almanac. Your ONLY source is the RECORD below. Follow every rule:
1. Exactly one sentence, past tense, plain English, at most 230 characters. Semicolons are allowed. No quotation marks.
2. Name only clubs listed under CLUBS, spelled exactly as listed there. Never name any other club, never a country's club league, never a youth or reserve side.
3. Name the clubs in the order of the list. Name at most five clubs: always the first club, the MAIN CLUB and the FINAL CLUB, and skip minor stints in between.
4. The sentence must end on the FINAL CLUB. If its last season is 2025 or later write "now at <club>", otherwise "before moving to <club>" or "and later <club>". Never write that he retired or ended his career.
5. If MAIN CLUB is on the list, say he established himself or peaked there, with the years of that stint written like "2004-08" taken from the seasons listed.
6. Years: use only years that appear in the record (seasons, PRIME YEAR, HONOURS). Use at most two year ranges in all.
7. Say a player "returned" to a club only if that club appears in two separate entries of the list. Otherwise never use return, rejoined or back.
8. No honours, trophies, titles or wins, no achievements of any kind, no caps or goals totals, no adjectives of quality (legendary, prolific, elite, world-class, iconic) and no vague spans such as "over a decade". Only where he played and when.
9. Do not mention a position other than POSITION, and a nationality only if it is NATIONALITY.
10. Do not invent: loans, transfers, injuries, roles or reasons are not in the record, so never write them.
Style examples (invented players): "Began at Northvale, established himself at Eastport United (2009-14), then played for Marlow Rovers and later Dunmore Athletic." and "Came through at Harbour City, peaked at Kestrel FC (2016-20) and is now at Dunmore Athletic."
Return JSON only: {"text":"..."}.`

const SENT = (t: string) => t.replace(/\b(?:\d|[IVX]+|[A-Z]|St|Jr|Sr|Dr|Mr|FC|AC|SC|CF)\./g, '').split(/[.!?]\s+(?=[A-ZÀ-Ý])/).length
const BAD = /\b(legend\w*|prolific|elite|renowned|world-class|iconic|famous|decades?|loan\w*|injur\w*|retire[sd]?|won|win|wins|winning|champions?|championships?|titles?|trophy|trophies|lifted|claimed|career)\b/i

function check(id: string, d: Doc, stints: Stint[], text: string): string | null {
  if (!text || text.length > 260) return 'empty or over 260 characters'
  if (SENT(text) !== 1) return 'not one sentence'
  if (/["“”]/.test(text)) return 'quotation marks'
  const bad = text.match(BAD); if (bad) return `word not allowed: ${bad[1]}`
  const f = ' ' + fold(text) + ' '
  const firstAt = (s: Stint) => Math.min(...s.phrases.map((p) => f.indexOf(' ' + p + ' ')).filter((i) => i >= 0), 1e9)
  const lastAt = (s: Stint) => Math.max(-1, ...s.phrases.map((p) => f.lastIndexOf(' ' + p + ' ')))
  const keys = [...new Set(stints.map((s) => s.key))]
  const byKey = new Map(stints.map((s) => [s.key, s])); const named = keys.filter((k) => firstAt(byKey.get(k)!) < 1e9)
  if (named.length < Math.min(2, keys.length)) return 'names fewer than two clubs of the list'
  if (named.length > 5) return 'names more than five clubs'
  let prev = -1
  for (const k of named) { const i = firstAt(byKey.get(k)!); if (i < prev) return `club out of order: ${byKey.get(k)!.name}`; prev = i }
  const repeated = named.find((k) => { const st = byKey.get(k)!; return lastAt(st) !== firstAt(st) })
  if (repeated && !/\b(return\w*|rejoin\w*|back)\b/i.test(text)) return `${byKey.get(repeated)!.name} is named twice without a return`
  for (const k of named) { const st = byKey.get(k)!; if (lastAt(st) !== firstAt(st) && !/\b(return\w*|rejoin\w*|back)\s+(?:to\s+|at\s+)?$/.test(f.slice(Math.max(0, lastAt(st) - 22), lastAt(st) + 1))) return `${st.name} is named twice, the second time without a return to it` }
  const finalKey = stints[stints.length - 1].key
  const lastNamed = [...named].sort((a, b) => lastAt(byKey.get(b)!) - lastAt(byKey.get(a)!))[0]
  if (lastNamed !== finalKey) return `does not end on the final club ${stints[stints.length - 1].name}`
  const years = new Set<number>([Number(d.player.primeYear)])
  for (const r of (d.player.career ?? []) as Doc[]) { const y = Number(String(r.season).slice(0, 4)); years.add(y); years.add(y + 1); const m = String(r.season).match(/\/(\d\d)$/); if (m) years.add(Math.floor(y / 100) * 100 + Number(m[1])) }
  for (const h of (d.player.honours ?? []) as Doc[]) { const y = Number(String(h.season).slice(0, 4)); years.add(y); years.add(y + 1) }
  let noClubs = text; for (const st of stints) noClubs = noClubs.split(st.name).join(' ')
  const yearTokens = [...noClubs.matchAll(/\b(1[89]\d\d|20[0-3]\d)\b/g)].map((m) => Number(m[1]))
  for (const y of yearTokens) if (!years.has(y)) return `year ${y} not in the record`
  const nums = new Set<number>()
  for (const s of stints) { nums.add(s.apps); nums.add(s.goals) }
  for (const r of (d.player.nationalTeam ?? []) as Doc[]) { nums.add(r.caps); nums.add(r.goals) }
  const caps = ((d.player.nationalTeam ?? []) as Doc[]).reduce((n, r) => n + (r.caps ?? 0), 0); nums.add(caps)
  const stripped = noClubs.replace(/\b(1[89]\d\d|20[0-3]\d)(?:\/\d\d)?\b/g, ' ').replace(/\b\d\d(?=\b)(?<=[-–]\d\d)/g, ' ')
  for (const m of stripped.matchAll(/\b(\d+)\b/g)) if (!nums.has(Number(m[1]))) return `number ${m[1]} not in the record`
  const honours = ((d.player.honours ?? []) as Doc[]).map((h) => fold(String(h.competition)))
  void honours
  const doc = structuredClone(d); doc.player.careerSummary = text
  const mini = { ...almanac, people: new Map([[id, doc]]) }
  const found = audit(mini, new Set([id])).filter((x) => x.field === 'careerSummary' && x.kind !== 'prime' && x.kind !== 'last')
  if (found.length) return `audit: ${found.map((b) => `${b.kind} ${b.words}`).join(', ')}`
  return null
}

// ---- revise: edit the old text instead of writing a new one ----
const GENERIC = new Set(['sporting', 'united', 'city', 'real', 'athletic', 'club', 'sport', 'sports', 'atletico', 'racing', 'union', 'town', 'rovers', 'olympic', 'national', 'nacional', 'deportivo', 'football', 'futbol', 'association', 'de', 'la', 'the', 'saint', 'santa', 'central'])
const COMPETITION = /\b(champions league|champions cup|europa league|uefa cup|cup winners cup|world cup|european championship|euro 20\d\d|euro 19\d\d|copa america|libertadores|sudamericana|copa del rey|fa cup|league cup|serie a|premier league|la liga|bundesliga|ligue 1|eredivisie|primeira liga|scudetto|ballon d or|golden boot|golden ball|golden shoe|olympic(?:s| games| gold| silver| bronze)?|super cup|supercup|confederations cup|africa cup of nations|asian cup|gold cup|treble)\b/g

interface Wiki { description: string; lang: string; title: string; extract: string }
let wikiCache: Record<string, Wiki> | null = null, oldCache: Record<string, string> | null = null
const wikiOf = (id: string): Wiki | undefined => { wikiCache ??= JSON.parse(fs.readFileSync(path.join(OUT, 'open', 'prose-wiki.json'), 'utf8')); return wikiCache![id] }
const oldOf = (id: string): string => { oldCache ??= JSON.parse(fs.readFileSync(path.join(OUT, 'open', 'prose-old.json'), 'utf8')); return oldCache![id] ?? '' }

function reviseRecord(id: string, d: Doc, stints: Stint[]): string {
  const p = d.player
  const honours = ((p.honours ?? []) as Doc[]).slice(0, 30).map((h) => `${h.competition} ${h.season} (${almanac.clubs.get(h.team)?.name ?? nameOf.get(h.team) ?? h.team})`).join('; ')
  const awards = ((p.awards ?? []) as Doc[]).slice(0, 12).map((a) => `${a.name} ${a.season}`).join('; ')
  const w = wikiOf(id)
  return [
    record(id, d, stints).replace(/\nHONOURS: .*/, ''),
    `HONOURS: ${honours || 'none recorded'}`,
    `AWARDS: ${awards || 'none recorded'}`,
    `WIKIDATA DESCRIPTION: ${w?.description || 'none'}`,
    `WIKIPEDIA (${w?.lang || 'no article'}): ${w?.extract || 'none'}`,
  ].join('\n')
}

const REVISE = `You correct the careerSummary of one football player in an almanac. You get the OLD TEXT, the player's RECORD, and what Wikidata and Wikipedia say about him. The RECORD is authoritative for the clubs he played for and the seasons; Wikidata and Wikipedia are context for what the record lacks (honours, captaincy, the way he played, how his career went on).
The old text is wrong in at least one place against the record. EDIT IT, do not write a new one. Rules:
1. Keep the old text's voice, structure, rhythm and length: the edit is at most 40% longer than the old text. Keep every detail that is right, with its own words. If the old text is lively, the edit is lively; do not turn it into a list of clubs.
2. Change only what is wrong: a club the CLUBS list does not show (replace it with the club that fits the story, or drop it), years or spells the record does not support, clubs in the wrong order, "returned" to a club he never left, a position or nationality that is not his.
3. The text must not leave the reader believing his career ended at a club that is not his FINAL CLUB. If the old text stops earlier, add the later stage as ONE short clause in the same voice that names the FINAL CLUB and at most one club before it; never list the later clubs one after the other (if the last season of the FINAL CLUB is 2025 or later, he is "now at" it). Never write that he retired or ended his career unless the Wikipedia text says so.
4. Name clubs only from CLUBS, spelled as listed or in their usual short form (Milan, Porto, Wolfsburg). Never name another club, nor a youth or reserve side.
5. Honours, awards, captaincy and words of quality (the colour of the old text) stay if HONOURS, AWARDS or the Wikipedia text state them (an Olympic gold listed under HONOURS stays); a claim they do not state is REMOVED, not reworded. Add a fact from them only where it fits the old text's voice. Never invent anything: no loans, injuries, transfers or reasons that the sources do not state.
6. Years and numbers only from the RECORD or from the Wikipedia text.
7. Plain English, past tense (present tense only for "now at"), no quotation marks, at most two sentences and 320 characters.
Return JSON only: {"text":"..."}.`

function distinct(name: string): string[] { return fold(name).split(' ').filter((t) => t.length >= 4 && !MINOR.has(t) && !GENERIC.has(t)) }

function checkRevise(id: string, d: Doc, stints: Stint[], text: string, old: string): string | null {
  const cap = Math.min(340, Math.max(Math.round(old.length * 1.4), 150))
  if (!text || text.length > cap) return `empty or over ${cap} characters (the old text has ${old.length}; keep within 40% of it)`
  if (NOT_A_CLUB.test(text)) return 'repeats a footnote of the source as if it were a club'
  const namedCount = (t: string) => { const f = ' ' + fold(t) + ' '; return new Set(stints.filter((st) => st.phrases.some((ph) => f.includes(' ' + ph + ' '))).map((st) => st.key)).size }
  if (namedCount(text) > Math.max(namedCount(old) + 2, 3)) return `names ${namedCount(text)} clubs where the old text names ${namedCount(old)}: do not list the later clubs, name only the final club and at most one before it`
  if (SENT(text) > 2) return 'more than two sentences'
  if (/["“”]/.test(text)) return 'quotation marks'
  const w = wikiOf(id)
  const support = fold([(d.player.honours ?? []).map((h: Doc) => h.competition).join(' '), (d.player.awards ?? []).map((a: Doc) => a.name).join(' '), w?.extract ?? '', w?.description ?? ''].join(' '))
  const oldFold = fold(old)  // a claim the old text already made stays (minimal edit); only a claim the edit adds needs support
  for (const m of fold(text).matchAll(new RegExp(COMPETITION.source, 'g'))) if (!support.includes(m[1]) && !oldFold.includes(m[1])) return `claims "${m[1]}", which neither the record nor Wikipedia states: remove that claim from the text`
  const ft = fold(text)
  const final = stints[stints.length - 1]
  const named = final.phrases.some((ph) => (' ' + ft + ' ').includes(' ' + ph + ' ')) || (distinct(final.name).length > 0 && distinct(final.name).every((t) => ft.split(' ').includes(t)))
  if (!named) return `does not name his final club ${final.name}`
  if (/\b(retire[sd]?|retirement|ended his career|concluded his career|finished his career|final years)\b/i.test(text) && !/retire/i.test(w?.extract ?? '')) return 'says he retired or ended his career, which Wikipedia does not state'
  const years = new Set<number>([Number(d.player.primeYear)])
  for (const r of (d.player.career ?? []) as Doc[]) { const y = Number(String(r.season).slice(0, 4)); years.add(y); years.add(y + 1); const m = String(r.season).match(/\/(\d\d)$/); if (m) years.add(Math.floor(y / 100) * 100 + Number(m[1])) }
  for (const h of [...((d.player.honours ?? []) as Doc[]), ...((d.player.awards ?? []) as Doc[])]) { const y = Number(String(h.season).slice(0, 4)); if (y) { years.add(y); years.add(y + 1) } }
  for (const y of (w?.extract ?? '').match(/\b(?:1[89]\d\d|20[0-3]\d)\b/g) ?? []) years.add(Number(y))
  let noClubs = text; for (const st of stints) noClubs = noClubs.split(st.name).join(' ')
  for (const m of noClubs.matchAll(/\b(1[89]\d\d|20[0-3]\d)\b/g)) if (!years.has(Number(m[1]))) return `year ${m[1]} is in neither the record nor Wikipedia`
  const nums = new Set<number>()
  for (const s of stints) { nums.add(s.apps); nums.add(s.goals) }
  const nt = (d.player.nationalTeam ?? []) as Doc[]; nums.add(nt.reduce((n, r) => n + (r.caps ?? 0), 0)); nums.add(nt.reduce((n, r) => n + (r.goals ?? 0), 0))
  for (const r of nt) { nums.add(r.caps); nums.add(r.goals) }
  for (const n of (w?.extract ?? '').match(/\b\d+\b/g) ?? []) nums.add(Number(n))
  for (const n of old.replace(/\b(1[89]\d\d|20[0-3]\d)\b/g, ' ').match(/\b\d+\b/g) ?? []) nums.add(Number(n))  // a figure the old text gave (caps, titles, ages) stays
  const stripped = noClubs.replace(/\b(1[89]\d\d|20[0-3]\d)(?:\/\d\d)?\b/g, ' ').replace(/\b\d\d(?=\b)(?<=[-–]\d\d)/g, ' ').replace(/\b(\d+)(?:st|nd|rd|th)\b/g, ' ')
  for (const m of stripped.matchAll(/\b(\d+)\b/g)) if (!nums.has(Number(m[1]))) return `number ${m[1]} is in neither the record nor Wikipedia`
  const doc = structuredClone(d); doc.player.careerSummary = text
  const mini = { ...almanac, people: new Map([[id, doc]]) }
  const found = audit(mini, new Set([id])).filter((x) => x.field === 'careerSummary' && x.kind !== 'prime')
  if (found.length) return `audit: ${found.map((b) => `${b.kind} ${b.words} (${b.contradicts})`).join(', ')}`
  return null
}

const words = (t: string) => new Set(fold(t).split(' ').filter((x) => x.length > 2))
const similarity = (a: string, b: string): number => { const x = words(a), y = words(b); const i = [...x].filter((t) => y.has(t)).length; return i / Math.max(1, x.size + y.size - i) }

async function revise(): Promise<void> {
  const fin = String(flags.get('findings') ?? path.join(OUT, 'open', 'prose-findings-m3.jsonl'))
  const out = String(flags.get('out') ?? path.join(OUT, 'open', 'prose-revise.jsonl'))
  const kind = String(flags.get('kind') ?? 'last')
  const done = new Set(readJsonl(out).map((r) => r.id))
  let ids = flags.has('ids') ? String(flags.get('ids')).split(',') : [...new Set(readJsonl(fin).filter((f) => f.kind === kind && f.field === 'careerSummary').map((f) => f.id as string))].sort()
  ids = ids.filter((id) => !done.has(id)).slice(Number(flags.get('offset') ?? 0))
  if (Number(flags.get('limit'))) ids = ids.slice(0, Number(flags.get('limit')))
  console.log(`${ids.length} texts to revise with ${MODEL}`)
  let i = 0, ok = 0, fail = 0
  const worker = async () => {
    for (;;) {
      const id = ids[i++]; if (!id) return
      const d = almanac.people.get(id)!; const stints = stintsOf(d); const old = oldOf(id)
      if (!old || stints.length < 1) { appendJsonl(out, { id, field: 'careerSummary', before: old, text: null, refused: 'no old text or no stints' }); fail++; continue }
      let reason = '', final: string | null = null, lastText = ''
      for (let attempt = 0; attempt < 3 && !final; attempt++) {
        const answer = await call(`${REVISE}${reason ? `\n\nYour previous answer was refused: ${reason}. Fix exactly that and keep the rest of the old text's voice.` : ''}\n\nOLD TEXT\n${old}\n\nRECORD\n${reviseRecord(id, d, stints)}`)
        const text = String(parseJsonObject(answer ?? '')?.text ?? '').trim()
        let bad = answer ? checkRevise(id, d, stints, text, old) : 'no answer'
        if (bad?.startsWith('audit: last')) {
          const row = bad.match(/last row is ([^)\s]+)/)?.[1]; const nm = (row && almanac.clubs.get(row)?.name) || stints[stints.length - 1].name
          bad = `the last club your text names is not one of his last two spells; end the text with a short clause that names ${nm}${nm !== stints[stints.length - 1].name ? ` and then ${stints[stints.length - 1].name}` : ''}`
        }
        if (text) lastText = text
        if (!bad) final = text; else reason = bad
      }
      if (final) { appendJsonl(out, { id, field: 'careerSummary', before: old, text: final, similarity: Math.round(similarity(old, final) * 100) / 100 }); ok++ }
      else { appendJsonl(out, { id, field: 'careerSummary', before: old, text: null, refused: reason, attempt: lastText }); fail++ }
      if ((ok + fail) % 50 === 0) console.log(`  ${ok} ok, ${fail} refused`)
    }
  }
  await Promise.all(Array.from({ length: Number(flags.get('concurrency') ?? 8) }, worker))
  console.log(`done: ${ok} ok, ${fail} refused`)
}

async function call(prompt: string): Promise<string | null> {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, temperature: 0.2, max_tokens: Number(flags.get('max-tokens') ?? 8000), messages: [{ role: 'user', content: prompt }] }),
      signal: AbortSignal.timeout(120_000),
    })
    if (!res.ok) { console.error(`  OpenRouter ${res.status}`); return null }
    const data = (await res.json()) as { choices?: { finish_reason?: string; message?: { content?: string } }[] }
    const c = data.choices?.[0]
    if (!c?.message?.content) console.error(`  empty answer, finish_reason ${c?.finish_reason}`)
    return c?.message?.content ?? null
  } catch (e) { console.error(`  call failed: ${String((e as Error)?.message ?? e).slice(0, 100)}`); return null }
}

async function propose(): Promise<void> {
  const fin = String(flags.get('findings') ?? path.join(OUT, 'open', 'prose-findings.jsonl'))
  const out = String(flags.get('out') ?? path.join(OUT, 'open', 'prose-career.jsonl'))
  const kind = String(flags.get('kind') ?? 'last')
  const done = new Set(readJsonl(out).map((r) => r.id))
  let ids = [...new Set(readJsonl(fin).filter((f) => f.kind === kind && f.field === 'careerSummary').map((f) => f.id as string))].filter((id) => !done.has(id))
  ids = ids.slice(Number(flags.get('offset') ?? 0))
  if (Number(flags.get('limit'))) ids = ids.slice(0, Number(flags.get('limit')))
  console.log(`${ids.length} texts to regenerate with ${MODEL}`)
  let i = 0, ok = 0, fail = 0
  const worker = async () => {
    for (;;) {
      const id = ids[i++]; if (!id) return
      const d = almanac.people.get(id)!; const stints = stintsOf(d)
      const before = d.player.careerSummary
      if (stints.length < 2) { appendJsonl(out, { id, field: 'careerSummary', before, text: null, refused: 'fewer than two stints' }); fail++; continue }
      let reason = '', final: string | null = null
      for (let attempt = 0; attempt < 3 && !final; attempt++) {
        const answer = await call(`${INSTRUCTIONS}${reason ? `\n\nYour previous answer was refused: ${reason}. Fix exactly that.` : ''}\n\nRECORD\n${record(id, d, stints)}`)
        const text = String(parseJsonObject(answer ?? '')?.text ?? '').trim()
        const bad = answer ? check(id, d, stints, text) : 'no answer'
        if (!bad) final = text; else reason = bad
      }
      if (final) { appendJsonl(out, { id, field: 'careerSummary', before, text: final }); ok++ }
      else { appendJsonl(out, { id, field: 'careerSummary', before, text: null, refused: reason }); fail++ }
      if ((ok + fail) % 50 === 0) console.log(`  ${ok} ok, ${fail} refused`)
    }
  }
  await Promise.all(Array.from({ length: Number(flags.get('concurrency') ?? 8) }, worker))
  console.log(`done: ${ok} ok, ${fail} refused`)
}

/** Re-check the last attempt of every refused row of an unresolved list under the current check; writes the ones that now pass. */
function recheckAttempts(): void {
  const rows = JSON.parse(fs.readFileSync(rest[1], 'utf8')) as { id: string; refused: string; attempt: string }[]
  const out = String(flags.get('out') ?? path.join(OUT, 'open', 'prose-revise3.jsonl')); fs.writeFileSync(out, '')
  let ok = 0
  for (const r of rows) {
    if (!r.attempt) { console.log(`${r.id}: no attempt`); continue }
    const d = almanac.people.get(r.id)!; const old = oldOf(r.id)
    const bad = checkRevise(r.id, d, stintsOf(d), r.attempt, old)
    if (bad) { console.log(`${r.id}: still refused: ${bad.slice(0, 110)}`); continue }
    appendJsonl(out, { id: r.id, field: 'careerSummary', before: old, text: r.attempt, similarity: Math.round(similarity(old, r.attempt) * 100) / 100 }); ok++
  }
  console.log(`${ok} of ${rows.length} now pass`)
}

function recheck(): void {
  const file = rest[1]; const rows = readJsonl(file); let dropped = 0
  const out = rows.map((r) => {
    if (!r.text) return r
    const d = almanac.people.get(r.id)!; const bad = check(r.id, d, stintsOf(d), r.text)
    if (bad) { dropped++; return { id: r.id, field: r.field, before: r.before, text: null, refused: bad } }
    return r
  })
  fs.writeFileSync(file.replace(/\.jsonl$/, '') + '.checked.jsonl', out.map((r) => JSON.stringify(r)).join('\n') + '\n')
  console.log(`${rows.filter((r) => r.text).length - dropped} still pass, ${dropped} newly refused`)
}

async function apply(): Promise<void> {
  const rows = readJsonl(rest[1]).filter((r) => r.text)
  const changes: Change[] = []
  for (const r of rows) { const d = structuredClone(almanac.people.get(r.id)!); d.player.careerSummary = r.text; changes.push({ kind: 'person', id: r.id, doc: d }) }
  console.log(`${rows.length} texts`)
  if (!flags.has('apply')) { console.log('dry run; pass --apply'); return }
  console.log(await commit(changes) ? 'written, built and validated' : 'refused')
}

if (!process.env.OPENROUTER_API_KEY && (cmd === 'propose' || cmd === 'revise')) { console.error('OPENROUTER_API_KEY is not set'); process.exit(2) }
if (cmd === 'propose') await propose()
else if (cmd === 'revise') await revise()
else if (cmd === 'apply') await apply()
else if (cmd === 'recheck') recheck()
else if (cmd === 'recheck-attempts') recheckAttempts()
else { console.error('Usage: propose | revise | apply <file> [--apply]'); process.exit(2) }
void fs
