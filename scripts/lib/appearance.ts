// Appearance proposals: the format's look values, the checks a proposed look must pass, the players a run covers, the
// per-player input built from an almanac doc, the prompt that asks a model to propose a look from Sonar's evidence, and
// the writer that sets a proposal on a doc while leaving height, build and features alone.
// Pure: no network, no file reads, no side effects.
import type { Almanac, Doc } from './almanac.ts'

export const HAIR_STYLES = ['crop', 'long', 'ponytail', 'curls', 'shaved', 'crest', 'bald'] as const
export const HAIR_COLOURS = ['black', 'dark-brown', 'brown', 'blond', 'red', 'grey', 'white'] as const
export const BEARD_STYLES = ['none', 'stubble', 'moustache', 'goatee', 'full'] as const
/** The beard's colours are the hair's; an absent beard colour means the hair's. */
export const BEARD_COLOURS = HAIR_COLOURS
export const SKIN_TONES = ['very-light', 'light', 'medium', 'dark', 'very-dark'] as const

/** The five look fields a proposal carries, in the order the format lists them. */
export const LOOK_FIELDS = ['skinTone', 'hairColour', 'hairStyle', 'beardStyle', 'beardColour'] as const

const LISTS: Record<string, readonly string[]> = {
  skinTone: SKIN_TONES, hairColour: HAIR_COLOURS, hairStyle: HAIR_STYLES,
  beardStyle: BEARD_STYLES, beardColour: BEARD_COLOURS,
}
const REQUIRED = ['skinTone', 'hairColour', 'hairStyle', 'beardStyle'] as const

const present = (v: unknown): boolean => v !== undefined && v !== null && v !== ''

/**
 * Why a proposed look cannot be saved, or an empty list. `hadBeardStyle` says whether the current look already has a
 * beard: a look that leaves the beard style out (which is still an error) may then carry a beard colour for it.
 */
export function validateLook(look: Doc, hadBeardStyle = false): string[] {
  const problems: string[] = []
  const known = new Set<string>(LOOK_FIELDS)
  for (const key of Object.keys(look ?? {})) {
    if (!known.has(key)) problems.push(`unexpected key ${key}`)
  }

  for (const field of REQUIRED) {
    const value = look?.[field]
    if (!present(value)) problems.push(`${field} is required`)
    else if (!LISTS[field].includes(value)) problems.push(`${field} ${JSON.stringify(value)} is not one of ${LISTS[field].join(', ')}`)
  }

  const hasBeard = present(look?.beardStyle) ? look.beardStyle !== 'none' : hadBeardStyle
  if (present(look?.beardColour)) {
    if (!BEARD_COLOURS.includes(look.beardColour)) problems.push(`beardColour ${JSON.stringify(look.beardColour)} is not one of ${BEARD_COLOURS.join(', ')}`)
    if (!hasBeard) problems.push('beardColour is given for a look with no beard')
  }
  return problems
}

/** The ids of the players a scope covers: those whose skin is medium or hair blond (`check`), or those missing a field
 * the game would otherwise draw at random (`missing`). Players without a player profile are left out; the ids are sorted. */
export function lookScope(almanac: Almanac, scope: 'check' | 'missing'): string[] {
  const ids: string[] = []
  for (const [id, doc] of almanac.people) {
    if (!doc?.player) continue
    const a = doc.appearance ?? {}
    if (scope === 'check') {
      if (a.skinTone === 'medium' || a.hairColour === 'blond') ids.push(id)
    } else if (!present(a.skinTone) || !present(a.hairColour) || !present(a.hairStyle) || !present(a.beardStyle)) {
      ids.push(id)
    }
  }
  return ids.sort()
}

/** The per-player input: identity and prime, the look fields the file already holds, and its free-text features. */
export function buildLookInput(id: string, doc: Doc): Doc {
  const a = doc.appearance ?? {}
  const currentLook: Doc = {}
  for (const field of LOOK_FIELDS) if (present(a[field])) currentLook[field] = a[field]
  return {
    id,
    name: doc.name?.full ?? doc.name?.known ?? id,
    born: doc.born,
    nationality: doc.nationality,
    role: doc.player?.role,
    primeYear: doc.player?.primeYear,
    currentLook,
    features: a.features,
  }
}

/** The prompt that asks a model for one player's look from the current values and Sonar's evidence. */
export function lookPrompt(input: Doc, sonarText: string): string {
  const { features, ...rest } = input
  const featuresLine = present(features)
    ? `His recorded features (free text, unverified, only a hint): ${features}`
    : 'No features are recorded for him.'
  return `You are proposing how one football player looked in his prime, for a game that draws people with flat colours.

Choose the look he had in his prime (${input.primeYear}) as photographed. Use only these values.

Skin tones, darkest to lightest:
- very-light #ecd2c2, light #d8b096, medium #b5845e (a warm tan, darker than olive Mediterranean skin), dark #7e5338, very-dark #563727.
Hair styles: ${HAIR_STYLES.join(', ')}.
Hair and beard colours: ${HAIR_COLOURS.join(', ')} (black #403a48, dark-brown #5c3b24, brown #8a5e36, blond #d9b04c, red #c4562a, grey, white).
Beard styles: ${BEARD_STYLES.join(', ')}.

Rules:
- Choose the look he had in his prime year (${input.primeYear}) as photographed, not today.
- skinTone: light for olive-skinned Mediterranean or South American people; medium only when he is clearly dark or tanned in photos; dark or very-dark for Black players and very dark skin. Do not infer skin from nationality alone.
- Keep the current value unless the evidence contradicts it; for a missing value, choose from the evidence.
- Hair blond only for clearly light-blond hair: light brown is brown, dark is dark-brown or black.
- A player with no beard is none. Give beardColour only with a beard; without one the game uses the hair colour.

The player (JSON):
${JSON.stringify(rest, null, 1)}

${featuresLine}

The Sonar research on how he looked around his prime year (primeYear ± 3):
${sonarText}

Return ONLY a valid JSON object in this shape. Start with { and end with }. No markdown, no explanation:
{"id": "${input.id}", "skinTone": "light", "hairColour": "brown", "hairStyle": "crop", "beardStyle": "stubble", "beardColour": "brown", "why": {"skinTone": "one line citing the evidence", "hairColour": "one line citing the evidence", "hairStyle": "one line citing the evidence", "beardStyle": "one line citing the evidence", "beardColour": "only when there is a beard"}}
Omit beardColour when beardStyle is none. The why object gives one line per field you decided, citing the evidence.`
}

/** A clone whose appearance carries the proposal's look; beardColour goes when there is no beard, and every other key
 * of appearance (height, build, features) is left as it was. */
export function applyLook(doc: Doc, proposal: Doc): Doc {
  const next = structuredClone(doc)
  next.appearance = next.appearance ?? {}
  for (const field of REQUIRED) {
    if (present(proposal?.[field])) next.appearance[field] = proposal[field]
  }
  if (proposal?.beardStyle === 'none' || !present(proposal?.beardColour)) delete next.appearance.beardColour
  else next.appearance.beardColour = proposal.beardColour
  return next
}
