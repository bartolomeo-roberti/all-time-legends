// Evidence-based ratings: the pilot's per-player input built from an almanac doc, the checks a model's 60-attribute
// proposal must pass, the proposal as the format's file values, a canonical vector for finding players who share a
// profile, and the prompt that asks a model to propose the 60 attributes from the current ones and Sonar's evidence.
// Pure: no network, no file reads, no side effects.
import { createHash } from 'node:crypto'
import { STAR_LADDER_TEXT } from './anchors.ts'
import { CATEGORY_GROUPS } from './dna.ts'
import { ratingOf, starsOf, type Almanac, type Doc } from './almanac.ts'

const FLATNESS = ['technical', 'physical', 'mental', 'tactical']
const GK_TECHNICAL_CAP = 3.0
const GK_OUTFIELD_MIN = 0.5
const GK_OUTFIELD_MAX = 1.5

/** An outfield player's goalkeeping value: a seeded draw of 7, 23 or 42 (0.5, 1.0 or 1.5 stars). */
export function outfieldKeepingValue(id: string, attr: string): number {
  const u = createHash('sha256').update(`${id}:${attr}`).digest().readUInt32BE(0) / 2 ** 32
  if (u < 0.60) return 7
  if (u < 0.85) return 23
  return 42
}

/** The pilot's input object for one player: identity, role, prime, honours, clubs and the current 60 as stars. */
export function buildInput(id: string, doc: Doc, _almanac: Almanac): Doc {
  const p = doc.player ?? {}
  const counted = (items: Doc[], key: (x: Doc) => string): Record<string, number> => {
    const counts = new Map<string, number>()
    for (const item of items) {
      const k = key(item)
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    // Highest count first; equal counts keep the order the first one appeared in.
    return Object.fromEntries([...counts].sort((a, b) => b[1] - a[1]))
  }
  const awardsTop = Object.fromEntries(Object.entries(counted(p.awards ?? [], (a) => String(a.name))).slice(0, 10))
  const clubs = new Map<string, [number, number]>()
  for (const row of p.career ?? []) {
    const club = String(row.club)
    const [apps, goals] = clubs.get(club) ?? [0, 0]
    clubs.set(club, [apps + Number(row.apps ?? 0), goals + Number(row.goals ?? 0)])
  }
  const attrs = p.attributes ?? {}
  return {
    id,
    name: doc.name?.full ?? doc.name?.known ?? id,
    born: doc.born,
    nationality: doc.nationality,
    role: p.role,
    mainPosition: p.mainPosition,
    otherPositions: p.otherPositions ?? [],
    foot: p.foot,
    primeYear: p.primeYear,
    mainClub: p.mainClub,
    statureStars: starsOf(p.stature),
    playingStyle: p.playingStyle,
    careerSummary: p.careerSummary,
    honoursByCompetition: counted(p.honours ?? [], (h) => String(h.competition)),
    awardsTop,
    clubsAppsGoals: Object.fromEntries([...clubs].sort((a, b) => b[1][0] - a[1][0])),
    currentStars: Object.fromEntries(Object.entries(CATEGORY_GROUPS).map(([c, keys]) => [
      c, Object.fromEntries(keys.map((a) => [a, starsOf(Number(attrs[c]?.[a] ?? 0))])),
    ])),
  }
}

/** The attributes of a grouped (or flat) stars object, by name. */
function entriesOf(stars: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>()
  if (!stars || typeof stars !== 'object') return out
  for (const [k, v] of Object.entries(stars as Record<string, unknown>)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [a, x] of Object.entries(v as Record<string, unknown>)) out.set(a, x)
    } else out.set(k, v)
  }
  return out
}

/** Why a proposed 60-attribute profile cannot be written, or an empty list. */
export function validateProposal(current: Doc, proposed: Doc, role: string): string[] {
  const problems: string[] = []
  const cur = entriesOf(current)
  const prop = entriesOf(proposed)
  const missing = [...cur.keys()].filter((a) => !prop.has(a))
  const extra = [...prop.keys()].filter((a) => !cur.has(a))
  if (missing.length) problems.push(`attributes missing: ${missing.join(', ')}`)
  if (extra.length) problems.push(`unexpected attributes: ${extra.join(', ')}`)

  const off: string[] = []
  for (const a of cur.keys()) {
    if (!prop.has(a)) continue
    const v = prop.get(a)
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0.5 || v > 7 || !Number.isInteger(v * 2)) {
      off.push(`${a}=${JSON.stringify(v)}`)
    }
  }
  if (off.length) problems.push(`values off the 0.5–7 half-step grid: ${off.join(', ')}`)

  const keeper = role === 'goalkeeper'
  if (keeper) {
    const over = CATEGORY_GROUPS.technical.filter((a) => typeof prop.get(a) === 'number' && (prop.get(a) as number) > GK_TECHNICAL_CAP)
    if (over.length) problems.push(`a goalkeeper's technical attributes over ${GK_TECHNICAL_CAP}: ${over.join(', ')}`)
  } else {
    const bad = CATEGORY_GROUPS.goalkeeping.filter((a) => {
      const v = prop.get(a)
      return prop.has(a) && (typeof v !== 'number' || v < GK_OUTFIELD_MIN || v > GK_OUTFIELD_MAX)
    })
    if (bad.length) problems.push(`an outfielder's goalkeeping attributes must be half-steps between ${GK_OUTFIELD_MIN} and ${GK_OUTFIELD_MAX}: ${bad.join(', ')}`)
  }

  for (const c of FLATNESS) {
    const vals = CATEGORY_GROUPS[c].map((a) => prop.get(a))
    if (vals.length && vals.every((v) => typeof v === 'number' && v === vals[0])) {
      problems.push(`all ten ${c} attributes are ${vals[0]}`)
    }
  }
  return problems
}

/** A grouped stars profile as the format's file values, in the file's group layout. */
export function toRatings(stars: Doc): Record<string, Record<string, number>> {
  const values = entriesOf(stars)
  return Object.fromEntries(Object.entries(CATEGORY_GROUPS).map(([c, keys]) => [
    c, Object.fromEntries(keys.map((a) => [a, ratingOf(Number(values.get(a)))])),
  ]))
}

/** The 60 file values of a player in canonical order, as one string. */
export function vectorKey(doc: Doc): string {
  return Object.entries(CATEGORY_GROUPS)
    .flatMap(([c, keys]) => keys.map((a) => String(doc?.player?.attributes?.[c]?.[a] ?? '')))
    .join(',')
}

/** The ids of players whose 60-value vector equals another player's, sorted. */
export function identicalIds(almanac: Almanac): string[] {
  const byVector = new Map<string, string[]>()
  for (const [id, doc] of almanac.people) {
    if (!doc?.player?.attributes) continue
    const key = vectorKey(doc)
    const ids = byVector.get(key) ?? []
    ids.push(id)
    byVector.set(key, ids)
  }
  return [...byVector.values()].filter((ids) => ids.length > 1).flat().sort()
}

const PROPOSE_STEP = `Propose the 60 attributes, using the scale below. One skill, one number, the same for everyone and for every era. A difference of 0.5 from the current value is normal variance: leave it. Move a value only when the Sonar evidence puts the skill on a different rung of the ladder. This exists because many players share an identical profile: where the evidence shows a real difference between a player and others like him (height and aerial play, sweeping, distribution, a strong foot, pace, set pieces), express it.`

const VALUE_RULES = `Rules the values must obey:
- Every value is a multiple of 0.5 between 0.5 and 7. Nothing else is accepted.
- Keep the same 60 attribute names and groups as \`currentStars\`.
- An outfield player: all ten \`goalkeeping\` attributes stay between 0.5 and 1.5 (keep their current values).
- A goalkeeper: rate the ten \`goalkeeping\` attributes one by one (reflexes, shotStopping, handling, parrying, aerialCommand, oneOnOnes, gkPositioning, distribution, sweeping, penaltySaving). The top keepers must differ where they differ in reality. His \`technical\` attributes are at most 3.0.
- Not all ten attributes of one category may be equal.
- Do not change the stature.`

/** The prompt that asks a model for the pilot's output object from the current profile and Sonar's evidence. */
export function proposalPrompt(input: Doc, sonarText: string): string {
  return `You are proposing evidence-based ratings for one football player.

${PROPOSE_STEP}

${STAR_LADDER_TEXT}

${VALUE_RULES}

The player's identity and current profile (JSON):
${JSON.stringify(input, null, 1)}

The Sonar research on how he really played around his prime year (primeYear ± 3):
${sonarText}

Return ONLY a valid JSON object in this shape. Start with { and end with }. No markdown, no explanation:
{"id": "${input.id}", "sonarSources": ["url", ...], "stars": {"technical": {"ballControl": 7.0, ...}, "physical": {...}, "mental": {...}, "tactical": {...}, "goalkeeping": {...}, "intangibles": {...}}, "changes": [{"attr": "ballControl", "from": 6.5, "to": 7.0, "why": "one line citing the evidence"}]}
\`stars\` holds all 60 values (changed or not); \`changes\` lists only the ones that differ from \`currentStars\`.`
}
