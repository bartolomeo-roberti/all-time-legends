// The rating of a player by a model: the prompt Football Reborn's editor rates with (its calibration in anchors.ts), the
// checks an answer must pass, and the answer as the format's ratings. Ratings describe the player at his prime year, on one
// scale across eras: the model answers in stars (0.5–7, half-steps), the files hold 0–255 (ratingOf in almanac.ts).
import { CATEGORY_GROUPS, SUBATTRIBUTES } from './dna.ts'
import { SS_SCALE_TEXT, STAR_LADDER_TEXT, levelKeeper } from './anchors.ts'
import { ratingOf, type Doc } from './almanac.ts'
import { outfieldKeepingValue } from './evidence-rating.ts'

export const POSITIONS = ['GK', 'LDF', 'CDF', 'RDF', 'LDM', 'CDM', 'RDM', 'LMF', 'CMF', 'RMF', 'LAM', 'CAM', 'RAM', 'LFW', 'CFW', 'RFW']
export const PRIME_AGE_MIN = 18
const FLATNESS = ['technical', 'physical', 'mental', 'tactical']

export interface Subject { knownAs: string; born: number; position?: string; context?: string }

export function ratingPrompt(players: Subject[], currentYear = new Date().getFullYear()): string {
  const lines = players.map((p, i) => `${i + 1}. ${p.knownAs} (born ${p.born}${p.position ? `, ${p.position}` : ''})${p.context ? ` — ${p.context}` : ''}`).join('\n')
  return `Rate these ${players.length} football players for a database. Each needs these 60 attributes on a ★ scale (0.5–7.0, half-steps): ${SUBATTRIBUTES.join(',')}.

primeYear (REQUIRED for every player): the year of his ACTUAL career peak, judged from real football knowledge — NOT a formula like birthYear+26. HARD CONSTRAINT: primeYear must NEVER exceed ${currentYear}. primeYear is a season he PLAYED, at ${PRIME_AGE_MIN} or older: never a year as coach, never a season after his playing career ended.

mainPosition (REQUIRED): one of ${POSITIONS.join(', ')}; a winger or wide attacker is LFW or RFW. foot (REQUIRED): right, left or both.

statureScore (OVERALL ability, REQUIRED for every player): judge the player's REAL historical caliber on this scale.
${SS_SCALE_TEXT}

${STAR_LADDER_TEXT}
Use statureScore as the overall calibration guide, then place each of the 60 sub-attributes on the ★ ladder above.

Players:
${lines}

RULES:
- Create SPIKY profiles: every player needs clear strengths (6+ in 2-3 attributes) AND clear weaknesses (3- in 2-3 attributes). No flat profiles.
- GK players: reflexes,shotStopping,handling,parrying in 5-7 range. A goalkeeper's technical attributes are usually 0.5-1.5, a rule of thumb and not a ceiling: a keeper who takes free kicks or penalties, has scored many goals or is noted for his passing and control gets those attributes on the outfield scale, as high as an outfielder with the same record. Never set all 10 technical attrs to the same value.
- Outfield players: every GK attribute (${CATEGORY_GROUPS.goalkeeping.join(',')}) is 0.5.
- Rate every attribute from the player's record and reputation, whatever his position or role: no attribute has a ceiling or a floor because of the line he plays in. A defender who dribbles like a winger gets the dribbling of a winger, a defender or a keeper who takes free kicks and scores many goals gets the shooting of a forward, a forward who defends gets the tackling of a defender, a keeper noted for his passing gets the passing of a midfielder. Role tendencies (centre-backs usually high in tackling/marking/positioning/heading, midfielders in passing/vision/decisions, forwards in finishing/dribbling/pace/offTheBall) are the default for a player with nothing special documented.

Return ONLY a valid JSON array of objects. Start with [ and end with ]. No markdown, no explanation. Each object must have knownAs, primeYear, mainPosition, foot, statureScore, and all 60 attributes.`
}

const onGrid = (v: unknown, lo: number) => typeof v === 'number' && v >= lo && v <= 7 && Number.isInteger(v * 2)

/** Why an answer cannot be written, or an empty list. Snaps numbers to half-steps first and sets an outfielder's goalkeeping to 0.5; ratingsOf replaces that with the seeded draw. */
export function checkAnswer(answer: Doc, goalkeeper: boolean): string[] {
  const why: string[] = []
  for (const a of [...SUBATTRIBUTES, 'statureScore']) if (typeof answer[a] === 'number') answer[a] = Math.round(answer[a] * 2) / 2
  const missing = SUBATTRIBUTES.filter((a) => !onGrid(answer[a], 0.5))
  if (missing.length) why.push(`attributes missing or off the 0.5–7 grid: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? '…' : ''}`)
  if (!onGrid(answer.statureScore, 1)) why.push(`statureScore ${answer.statureScore} is off the 1–7 grid`)
  if (!goalkeeper) for (const a of CATEGORY_GROUPS.goalkeeping) answer[a] = 0.5
  for (const c of FLATNESS) {
    const v = CATEGORY_GROUPS[c].map((a) => answer[a])
    if (v.every((x) => x === v[0])) why.push(`all ten ${c} attributes are ${v[0]}`)
  }
  return why
}

/** The answer as the format's player ratings: a keeper's goalkeeping set on his stature's level, an outfielder's from the seeded draw when an id is given, categories left to the format. */
export function ratingsOf(answer: Doc, goalkeeper: boolean, id?: string): { stature: number; attributes: Record<string, Record<string, number>> } {
  const stars: Record<string, number> = Object.fromEntries(SUBATTRIBUTES.map((a) => [a, answer[a]]))
  if (goalkeeper) Object.assign(stars, levelKeeper(stars, answer.statureScore))
  const attributes = Object.fromEntries(Object.entries(CATEGORY_GROUPS).map(([c, keys]) => [c, Object.fromEntries(keys.map((a) => [
    a,
    !goalkeeper && id && c === 'goalkeeping' ? outfieldKeepingValue(id, a) : ratingOf(stars[a]),
  ]))]))
  return { stature: ratingOf(answer.statureScore), attributes }
}
