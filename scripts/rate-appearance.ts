// Appearance from evidence: for each player, asks Sonar (perplexity/sonar) how he looked around his prime (skin tone,
// hair colour and style, beard), asks a Haiku model for the five look fields from the current values and that evidence,
// validates the proposal, and saves it to scripts/out/appearance/<id>.json. Nothing is written to the almanac unless
// --apply --write is given: then each saved valid proposal is applied with applyLook and written through the canonical
// writer, leaving height, build and features as they are. A rejected proposal goes to scripts/out/appearance-rejects.jsonl
// and the run moves on. Needs OPENROUTER_API_KEY (your own key) only when rating; HAIKU_MODEL,
// anthropic/claude-haiku-4.5 by default.
// Usage: node scripts/rate-appearance.ts --ids id,id [--limit N] [--concurrency N] [--force]
//        node scripts/rate-appearance.ts --scope check|missing [--limit N] [--concurrency N] [--force]
//        node scripts/rate-appearance.ts --apply [--write]
import fs from 'node:fs'
import path from 'node:path'
import { OUT, appendJsonl, args, commit, readAlmanac, sleep, type Change, type Doc } from './lib/almanac.ts'
import { LOOK_FIELDS, applyLook, buildLookInput, lookPrompt, lookScope, validateLook } from './lib/appearance.ts'
import { parseJsonObject } from './lib/llm-json.ts'
import { ask, requireKey } from './lib/openrouter.ts'

const SONAR_MODEL = 'perplexity/sonar'
const HAIKU_MODEL = process.env.HAIKU_MODEL || 'anthropic/claude-haiku-4.5'
const APPEARANCE = path.join(OUT, 'appearance')
const REJECTS = path.join(OUT, 'appearance-rejects.jsonl')
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 90_000

const LABELS: Record<string, string> = {
  skinTone: 'skin', hairColour: 'hair', hairStyle: 'hair style', beardStyle: 'beard', beardColour: 'beard colour',
}

const { flags } = args()
const almanac = readAlmanac()

const present = (v: unknown): boolean => v !== undefined && v !== null && v !== ''

function reject(id: string, why: string | string[]): void {
  try {
    appendJsonl(REJECTS, { id, why })
  } catch (e) {
    console.error(`  ${id}: could not append to ${path.relative(process.cwd(), REJECTS)}: ${String((e as Error)?.message ?? e)}`)
  }
}

/** The five look fields an answer carries, without its id or why. */
function pickLook(answer: Doc): Doc {
  const look: Doc = {}
  for (const field of LOOK_FIELDS) if (present(answer[field])) look[field] = answer[field]
  return look
}

/** "skin medium->light, hair blond->dark-brown" or "no change". */
function changeLine(id: string, before: Doc, look: Doc): string {
  const rows: string[] = []
  for (const field of LOOK_FIELDS) {
    const from = before[field] ?? 'unset', to = look[field] ?? 'unset'
    if (from !== to) rows.push(`${LABELS[field]} ${from}->${to}`)
  }
  return rows.length ? `${id}: ${rows.join(', ')}` : `${id}: no change`
}

/** Sonar's answer text and the URLs it cites, or null when the call fails. */
async function askSonar(prompt: string): Promise<{ text: string; sources: string[] } | null> {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: SONAR_MODEL, temperature: 0.1, max_tokens: 1500,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) { console.error(`  OpenRouter ${res.status}`); return null }
    const data = (await res.json()) as Doc
    const text = data?.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim()) return null
    const sources: string[] = []
    const add = (url: unknown) => {
      const u = typeof url === 'string' ? url : (url as Doc)?.url
      if (typeof u === 'string' && u.trim() && !sources.includes(u)) sources.push(u)
    }
    for (const a of data?.choices?.[0]?.message?.annotations ?? []) add(a?.url_citation?.url)
    for (const c of data?.citations ?? []) add(c)
    return { text, sources }
  } catch (e) {
    console.error(`  Sonar call failed: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
    return null
  }
}

async function sonarEvidence(input: Doc): Promise<{ text: string; sources: string[] } | null> {
  const from = Number(input.primeYear) - 3, to = Number(input.primeYear) + 3
  const prompt = `Research how the football player ${input.name} (born ${input.born}, ${input.role}, ${input.nationality}) looked around ${input.primeYear} (${from}–${to}): his skin tone, his hair colour and style, and whether he had a beard or moustache or was clean-shaven. Describe what photographs and match footage show. Cite the sources you use. Be specific and factual; do not invent details.`
  for (let attempt = 0; attempt < 2; attempt++) {
    const got = await askSonar(prompt)
    if (got) return got
    if (attempt === 0) await sleep(1500)
  }
  return null
}

/** Runs fn over the items with at most n at a time, without a dependency. */
async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    for (;;) {
      const i = next++
      if (i >= items.length) return
      await fn(items[i])
    }
  })
  await Promise.all(workers)
}

async function ratePlayers(): Promise<number> {
  requireKey()
  const idsFlag = flags.get('ids')
  const scope = flags.get('scope')
  let ids: string[]
  if (typeof idsFlag === 'string') ids = idsFlag.split(',').map((s) => s.trim()).filter(Boolean)
  else if (scope === 'check' || scope === 'missing') ids = lookScope(almanac, scope)
  else {
    console.error('Usage: node scripts/rate-appearance.ts --ids id,id | --scope check|missing [--limit N] [--concurrency N] [--force]')
    return 2
  }
  const limit = Number(flags.get('limit')) || 0
  if (limit) ids = ids.slice(0, limit)
  const concurrency = Math.max(1, Math.min(8, Number(flags.get('concurrency')) || 4))
  const force = flags.has('force')

  console.log(`Rating ${ids.length} players with ${SONAR_MODEL} + ${HAIKU_MODEL}, ${concurrency} at a time.`)
  const results: { id: string; status: 'rated' | 'skipped' | 'rejected' }[] = []

  await pool(ids, concurrency, async (id) => {
    try {
      const file = path.join(APPEARANCE, `${id}.json`)
      if (fs.existsSync(file) && !force) {
        console.log(`${id}: skipped, ${path.relative(process.cwd(), file)} exists`)
        results.push({ id, status: 'skipped' })
        return
      }
      const doc = almanac.people.get(id)
      if (!doc?.player) {
        reject(id, 'no player of that id')
        console.log(`${id}: rejected, no player of that id`)
        results.push({ id, status: 'rejected' })
        return
      }
      const input = buildLookInput(id, doc)
      const sonar = await sonarEvidence(input)
      if (!sonar) {
        reject(id, 'the Sonar call failed twice')
        console.log(`${id}: rejected, the Sonar call failed twice`)
        results.push({ id, status: 'rejected' })
        return
      }

      const hadBeard = typeof doc.appearance?.beardStyle === 'string' && doc.appearance.beardStyle !== 'none'
      let proposal: Doc | null = null
      let problems: string[] = []
      for (let attempt = 0; attempt < 2; attempt++) {
        const prompt = lookPrompt(input, sonar.text) +
          (attempt ? `\n\nYour previous answer was rejected for these reasons:\n- ${problems.join('\n- ')}\nReturn a corrected JSON object only.` : '')
        const content = await ask(prompt, { model: HAIKU_MODEL, temperature: 0.2, maxTokens: 1500 })
        if (!content) { problems = ['the Haiku call returned no text']; continue }
        const answer = parseJsonObject(content)
        if (!answer) { problems = ['the answer was not a JSON object']; continue }
        const look = pickLook(answer)
        problems = validateLook(look, hadBeard)
        if (!problems.length) { proposal = { look, why: answer.why ?? {} }; break }
      }
      if (!proposal) {
        reject(id, problems)
        console.log(`${id}: rejected, ${problems.join('; ')}`)
        results.push({ id, status: 'rejected' })
        return
      }

      const before = input.currentLook as Doc
      const look = proposal.look as Doc
      fs.mkdirSync(APPEARANCE, { recursive: true })
      fs.writeFileSync(file, `${JSON.stringify({ id, sources: sonar.sources, before, look, why: proposal.why, sonarText: sonar.text }, null, 1)}\n`)
      console.log(changeLine(id, before, look))
      results.push({ id, status: 'rated' })
    } catch (e) {
      reject(id, `unexpected error: ${String((e as Error)?.message ?? e)}`)
      console.log(`${id}: rejected, unexpected error`)
      results.push({ id, status: 'rejected' })
    }
  })

  const rated = results.filter((r) => r.status === 'rated').length
  const skipped = results.filter((r) => r.status === 'skipped').length
  const rejected = results.filter((r) => r.status === 'rejected').length
  console.log(`${rated} rated, ${skipped} skipped, ${rejected} rejected.`)
  return 0
}

async function applyProposals(): Promise<number> {
  if (!fs.existsSync(APPEARANCE)) {
    console.log('No saved proposals in scripts/out/appearance: nothing to apply.')
    return 0
  }
  const files = fs.readdirSync(APPEARANCE).filter((f) => f.endsWith('.json')).sort()
  if (!files.length) {
    console.log('No saved proposals in scripts/out/appearance: nothing to apply.')
    return 0
  }

  const changes: Change[] = []
  const counts = new Map<string, number>(LOOK_FIELDS.map((f) => [f, 0]))
  let valid = 0
  for (const file of files) {
    const id = file.slice(0, -5)
    const doc = almanac.people.get(id)
    if (!doc?.player) { console.error(`  ${id}: no player of that id, skipped`); continue }
    let saved: Doc
    try {
      saved = JSON.parse(fs.readFileSync(path.join(APPEARANCE, file), 'utf8'))
    } catch {
      console.error(`  ${id}: not valid JSON, skipped`)
      continue
    }
    const hadBeard = typeof doc.appearance?.beardStyle === 'string' && doc.appearance.beardStyle !== 'none'
    const problems = validateLook(saved.look, hadBeard)
    if (problems.length) { console.error(`  ${id}: invalid proposal, skipped: ${problems.join('; ')}`); continue }
    const next = applyLook(doc, saved.look)
    const changed = LOOK_FIELDS.filter((f) => (next.appearance?.[f] ?? undefined) !== (doc.appearance?.[f] ?? undefined))
    for (const field of changed) counts.set(field, (counts.get(field) ?? 0) + 1)
    console.log(`${id}: ${changed.length ? changed.map((f) => `${LABELS[f]} ${doc.appearance?.[f] ?? 'unset'}->${next.appearance?.[f] ?? 'unset'}`).join(', ') : 'no change'}`)
    changes.push({ kind: 'person', id, doc: next })
    valid++
  }

  if (!flags.has('write')) {
    console.log(`Field changes: ${LOOK_FIELDS.map((f) => `${f} ${counts.get(f)}`).join(', ')}.`)
    console.log(`${valid} proposals valid; nothing written: rerun with --write to apply them.`)
    return 0
  }
  if (!changes.length) {
    console.log('No changes to write.')
    return 0
  }
  return (await commit(changes)) ? 0 : 1
}

process.exit(flags.has('apply') ? await applyProposals() : await ratePlayers())
