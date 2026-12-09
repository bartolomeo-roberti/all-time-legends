// Searches the web, through Perplexity's Sonar on OpenRouter, for the findings Wikidata could not settle: each person of
// scripts/out/factcheck-ambiguous.jsonl, and the identity of each person of provenance-suspect.jsonl. A fix needs a cited
// page and a second field of the answer agreeing with the almanac (his birth year, or his nationality or club), so a page
// about another man of the same name proposes nothing. Writes nothing to the almanac:
//   scripts/out/sonar-fixes.jsonl        fixes for apply-fixes.ts
//   scripts/out/sonar-unresolved.jsonl   what the search could not settle, with the reason
//   scripts/out/sonar-identity.jsonl     what the search found on each wrong QID: fix the QID by hand
// Each person settled is taken out of the ambiguous queue, so a rerun asks only about the rest.
// Needs OPENROUTER_API_KEY (your own key); SONAR_MODEL, perplexity/sonar by default.
// Usage: node scripts/factcheck-sonar.ts [--limit N]
import path from 'node:path'
import { OUT, ROLE_LETTER, appendJsonl, args, countries, qidOf, readAlmanac, readJsonl, sleep, writeJsonl, type Doc } from './lib/almanac.ts'
import { buildSonarFixLine, currentMatches, sonarGate, type FactField, type SonarPlayerFacts } from './lib/factcheck.ts'
import { askObject, requireKey } from './lib/openrouter.ts'

requireKey()
const SONAR_MODEL = process.env.SONAR_MODEL || 'perplexity/sonar'
const DELAY_MS = Number(process.env.SONAR_DELAY_MS) || 1500
const { flags } = args()
const limit = Number(flags.get('limit')) || 0
const almanac = readAlmanac()
const { nameOf } = countries()
const AMBIGUOUS = path.join(OUT, 'factcheck-ambiguous.jsonl')
const FIXES = path.join(OUT, 'sonar-fixes.jsonl'), UNRESOLVED = path.join(OUT, 'sonar-unresolved.jsonl')

function factsOf(raw: Doc): SonarPlayerFacts {
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  return {
    club: text(raw.club),
    birthYear: Number.isFinite(Number(raw.birthYear)) && raw.birthYear != null ? Number(raw.birthYear) : null,
    nationality: text(raw.nationality),
    role: raw.role === 'GK' ? 'P' : null,
    sources: Array.isArray(raw.sources) ? raw.sources.filter((s: unknown) => typeof s === 'string' && s.trim()) : [],
  }
}

const ambiguous = readJsonl(AMBIGUOUS)
const byPerson = Map.groupBy(ambiguous, (l) => String(l.playerId))
let people = [...byPerson.keys()]
if (limit) people = people.slice(0, limit)
console.log(`Asking ${SONAR_MODEL} about ${people.length} people of the ambiguous queue.`)
const settled = new Set<string>()

for (const id of people) {
  const d = almanac.people.get(id)
  const lines = byPerson.get(id)!
  const fields = [...new Set(lines.map((l) => l.field))] as FactField[]
  for (const f of fields) settled.add(`${id}:${f}`)
  if (!d) { appendJsonl(UNRESOLVED, { playerId: id, reason: 'the person is no longer in the almanac' }); continue }
  const born = Number(String(d.born).slice(0, 4))
  const current: Record<FactField, unknown> = {
    club: almanac.clubs.get(d.player?.mainClub)?.name ?? null, birthYear: born, nationality: nameOf.get(d.nationality) ?? null, role: ROLE_LETTER[d.player?.role],
  }
  const asked = fields.map((f) => `${f} (currently recorded as ${JSON.stringify(current[f])}, left unresolved because: "${lines.find((l) => l.field === f)?.reason ?? ''}")`)
  const raw = await askObject(`Football player "${d.name.known}", born ${born}. Search the web to verify these specific facts, which a prior check could not confirm: ${asked.join('; ')}.
Return JSON only, no markdown: {"club": "prime-era club name or null", "birthYear": NNNN or null, "nationality": "country name or null", "role": "GK" or null (ONLY if he actually played goalkeeper), "sources": ["url1", "url2"]}. Only include a field if you found a real, citable source for it — omit/null anything unconfirmed. "sources" must be real URLs you found, not invented.`, { model: SONAR_MODEL, temperature: 0.1, maxTokens: 800 })
  await sleep(DELAY_MS)
  if (!raw) { appendJsonl(UNRESOLVED, { playerId: id, knownAs: d.name.known, fields, reason: 'the call failed or the answer was not JSON' }); continue }
  const facts = factsOf(raw)
  for (const field of fields) {
    const proposed = field === 'club' ? facts.club : field === 'birthYear' ? facts.birthYear : field === 'nationality' ? facts.nationality : facts.role
    if (proposed == null) { appendJsonl(UNRESOLVED, { playerId: id, knownAs: d.name.known, field, reason: 'the search found no value it could cite' }); continue }
    if (currentMatches(field, proposed, current[field])) { console.log(`  CONFIRMED ${id} ${field}: ${JSON.stringify(current[field])}`); continue }
    const gate = sonarGate({ field, facts, dbBirthYear: born, dbNationality: current.nationality, dbClub: current.club })
    if (gate.verdict === 'fix') {
      appendJsonl(FIXES, buildSonarFixLine(id, d.name.known, field, current[field], proposed, facts, qidOf(d) ?? null))
      console.log(`  FIX ${id} ${field}: ${JSON.stringify(current[field])} → ${JSON.stringify(proposed)}`)
    } else appendJsonl(UNRESOLVED, { playerId: id, knownAs: d.name.known, field, current: current[field], proposed, reason: gate.reason })
  }
}

// Take what this run settled out of the queue, read again from disk.
const left = readJsonl(AMBIGUOUS).filter((l) => !settled.has(`${l.playerId}:${l.field}`))
writeJsonl(AMBIGUOUS, left)
console.log(`${settled.size} findings settled; ${left.length} left in the ambiguous queue.`)

const suspects = readJsonl(path.join(OUT, 'provenance-suspect.jsonl'))
const done = new Set(readJsonl(path.join(OUT, 'sonar-identity.jsonl')).map((r) => r.playerId))
for (const s of suspects.filter((x) => !done.has(x.playerId)).slice(0, limit || undefined)) {
  const d = almanac.people.get(s.playerId)
  const raw = await askObject(`Football player "${s.knownAs}", believed born ${s.birthYear ?? 'unknown'}${d ? `, nationality possibly ${nameOf.get(d.nationality)}` : ''}. A previous identity check found the wrong Wikidata entry for this name (it resolved to "${s.entityLabel}" born ${s.entityBirthYear ?? 'unknown'}, a different person). Search the web to find the CORRECT football player matching this name and birth year, and report what you find. Return JSON only: {"confirmedMatch": true/false, "wikidataQid": "Q..." or null, "club": "..." or null, "birthYear": NNNN or null, "nationality": "..." or null, "sources": ["url1", ...]}.`, { model: SONAR_MODEL, temperature: 0.1, maxTokens: 800 })
  appendJsonl(path.join(OUT, 'sonar-identity.jsonl'), { ...s, sonar: raw ?? null })
  await sleep(DELAY_MS)
}
console.log('Apply the fixes with: node scripts/apply-fixes.ts scripts/out/sonar-fixes.jsonl --apply')
