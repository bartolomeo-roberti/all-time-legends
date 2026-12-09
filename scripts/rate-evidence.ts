// Evidence-based ratings: for each player, asks Sonar (perplexity/sonar) how he really played around his prime, asks a
// Haiku model for the 60 sub-attributes on the half-star grid from the current profile plus that evidence, validates the
// proposal, and saves it to scripts/out/ratings/<id>.json. Nothing is written to the almanac unless --apply --write is
// given: then each saved proposal becomes the player's attributes through the canonical writer, with the stature and
// everything else left as they are. A rejected proposal goes to scripts/out/ratings-rejects.jsonl and the run moves on.
// Needs OPENROUTER_API_KEY (your own key) only when rating; HAIKU_MODEL, anthropic/claude-haiku-4.5 by default.
// Usage: node scripts/rate-evidence.ts --ids id,id [--limit N] [--concurrency N] [--force]
//        node scripts/rate-evidence.ts --identical [--limit N] [--concurrency N] [--force]
//        node scripts/rate-evidence.ts --apply [--write]
import fs from 'node:fs'
import path from 'node:path'
import { OUT, appendJsonl, args, commit, readAlmanac, sleep, type Change, type Doc } from './lib/almanac.ts'
import { CATEGORY_GROUPS } from './lib/dna.ts'
import { buildInput, identicalIds, proposalPrompt, toRatings, validateProposal } from './lib/evidence-rating.ts'
import { parseJsonObject } from './lib/llm-json.ts'
import { ask, requireKey } from './lib/openrouter.ts'

const SONAR_MODEL = 'perplexity/sonar'
const HAIKU_MODEL = process.env.HAIKU_MODEL || 'anthropic/claude-haiku-4.5'
const RATINGS = path.join(OUT, 'ratings')
const REJECTS = path.join(OUT, 'ratings-rejects.jsonl')
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 90_000

const { flags } = args()
const almanac = readAlmanac()

interface ChangeRow { attr: string; from: number; to: number; why?: string }

/** The attributes that differ, in canonical order, with the model's why where it gave one. */
function diffChanges(current: Doc, proposed: Doc, why = new Map<string, string>()): ChangeRow[] {
  const out: ChangeRow[] = []
  for (const [c, keys] of Object.entries(CATEGORY_GROUPS)) {
    for (const attr of keys) {
      const from = current?.[c]?.[attr]
      const to = proposed?.[c]?.[attr]
      if (from === to) continue
      const row: ChangeRow = { attr, from, to }
      const reason = why.get(attr)
      if (typeof reason === 'string' && reason.trim()) row.why = reason.trim()
      out.push(row)
    }
  }
  return out
}

function reject(id: string, why: string | string[]): void {
  try {
    appendJsonl(REJECTS, { id, why })
  } catch (e) {
    console.error(`  ${id}: could not append to ${path.relative(process.cwd(), REJECTS)}: ${String((e as Error)?.message ?? e)}`)
  }
}

/** The six groups in canonical order, whether the model answered grouped or flat. */
function canonicalStars(stars: Doc): Doc {
  const values = new Map<string, unknown>()
  for (const [k, v] of Object.entries(stars ?? {})) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [a, x] of Object.entries(v as Doc)) values.set(a, x)
    } else values.set(k, v)
  }
  return Object.fromEntries(Object.entries(CATEGORY_GROUPS).map(([c, keys]) => [
    c, Object.fromEntries(keys.map((a) => [a, values.get(a)])),
  ]))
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
  const prompt = `Research how the football player ${input.name} (born ${input.born}, ${input.role}, ${input.mainPosition}, ${input.nationality}) actually played around ${input.primeYear} (${from}–${to}). Cover his playing style, strengths, weaknesses, physical traits, set pieces and the roles he played. Cite the sources you use. Be specific and factual; do not invent details.`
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
  let ids: string[]
  if (flags.has('identical')) ids = identicalIds(almanac)
  else if (typeof idsFlag === 'string') ids = idsFlag.split(',').map((s) => s.trim()).filter(Boolean)
  else {
    console.error('Usage: node scripts/rate-evidence.ts --ids id,id | --identical [--limit N] [--concurrency N] [--force]')
    return 2
  }
  const limit = Number(flags.get('limit')) || 0
  if (limit) ids = ids.slice(0, limit)
  const concurrency = Math.max(1, Math.min(8, Number(flags.get('concurrency')) || 4))
  const force = flags.has('force')

  console.log(`Rating ${ids.length} players with ${SONAR_MODEL} + ${HAIKU_MODEL}, ${concurrency} at a time.`)
  const results: { id: string; status: 'rated' | 'skipped' | 'rejected'; changes?: number }[] = []

  await pool(ids, concurrency, async (id) => {
    try {
      const file = path.join(RATINGS, `${id}.json`)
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
      const input = buildInput(id, doc, almanac)
      const sonar = await sonarEvidence(input)
      if (!sonar) {
        reject(id, 'the Sonar call failed twice')
        console.log(`${id}: rejected, the Sonar call failed twice`)
        results.push({ id, status: 'rejected' })
        return
      }

      let proposal: Doc | null = null
      let problems: string[] = []
      for (let attempt = 0; attempt < 2; attempt++) {
        const prompt = proposalPrompt(input, sonar.text) +
          (attempt ? `\n\nYour previous answer was rejected for these reasons:\n- ${problems.join('\n- ')}\nReturn a corrected JSON object only.` : '')
        const content = await ask(prompt, { model: HAIKU_MODEL, temperature: 0.2, maxTokens: 4000 })
        if (!content) { problems = ['the Haiku call returned no text']; continue }
        const answer = parseJsonObject(content)
        if (!answer) { problems = ['the answer was not a JSON object']; continue }
        problems = validateProposal(input.currentStars, answer.stars as Doc, doc.player.role)
        if (!problems.length) { proposal = answer; break }
      }
      if (!proposal) {
        reject(id, problems)
        console.log(`${id}: rejected, ${problems.join('; ')}`)
        results.push({ id, status: 'rejected' })
        return
      }

      const why = new Map<string, string>()
      if (Array.isArray(proposal.changes)) {
        for (const row of proposal.changes as Doc[]) {
          if (row && typeof row.attr === 'string' && typeof row.why === 'string') why.set(row.attr, row.why)
        }
      }
      const stars = canonicalStars(proposal.stars as Doc)
      const changes = diffChanges(input.currentStars, stars, why)
      fs.mkdirSync(RATINGS, { recursive: true })
      fs.writeFileSync(file, `${JSON.stringify({ id, sonarSources: sonar.sources, stars, changes, sonarText: sonar.text }, null, 1)}\n`)
      console.log(`${id}: ${changes.length} changes`)
      results.push({ id, status: 'rated', changes: changes.length })
    } catch (e) {
      reject(id, `unexpected error: ${String((e as Error)?.message ?? e)}`)
      console.log(`${id}: rejected, unexpected error`)
      results.push({ id, status: 'rejected' })
    }
  })

  const rated = results.filter((r) => r.status === 'rated')
  const total = rated.reduce((n, r) => n + (r.changes ?? 0), 0)
  const skipped = results.filter((r) => r.status === 'skipped').length
  const rejected = results.filter((r) => r.status === 'rejected').length
  console.log(`${rated.length} rated (${total} changes), ${skipped} skipped, ${rejected} rejected.`)
  return 0
}

async function applyProposals(): Promise<number> {
  if (!fs.existsSync(RATINGS)) {
    console.log('No saved proposals in scripts/out/ratings: nothing to apply.')
    return 0
  }
  const files = fs.readdirSync(RATINGS).filter((f) => f.endsWith('.json')).sort()
  if (!files.length) {
    console.log('No saved proposals in scripts/out/ratings: nothing to apply.')
    return 0
  }

  const changes: Change[] = []
  let valid = 0
  for (const file of files) {
    const id = file.slice(0, -5)
    const doc = almanac.people.get(id)
    if (!doc?.player) { console.error(`  ${id}: no player of that id, skipped`); continue }
    let proposal: Doc
    try {
      proposal = JSON.parse(fs.readFileSync(path.join(RATINGS, file), 'utf8'))
    } catch {
      console.error(`  ${id}: not valid JSON, skipped`)
      continue
    }
    const input = buildInput(id, doc, almanac)
    const problems = validateProposal(input.currentStars, proposal.stars, doc.player.role)
    if (problems.length) { console.error(`  ${id}: invalid proposal, skipped: ${problems.join('; ')}`); continue }
    const rows = diffChanges(input.currentStars, proposal.stars)
    const next = structuredClone(doc)
    next.player.attributes = toRatings(proposal.stars)
    delete next.player.categories
    console.log(`${id}: ${rows.length} changes${flags.has('write') ? '' : ' (not written)'}`)
    changes.push({ kind: 'person', id, doc: next })
    valid++
  }

  if (!flags.has('write')) {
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
