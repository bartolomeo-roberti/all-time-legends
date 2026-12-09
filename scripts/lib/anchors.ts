// One calibration, imported everywhere a rating prompt is built (D48-5).
//
// Three scales live here — the ONLY place their prose exists in the repo (the third, COACH_SCALE, is G22's):
//   1. STAR_LADDER — the universal ★ sub-attribute ladder (0.5–7.0, half-steps). One skill, one
//      number, the SAME for everyone (a superstar and a journeyman with equal passing get the same
//      value). 7.0 = best-ever AT THAT ONE SKILL, not best player overall.
//   2. SS_SCALE — the statureScore holistic 1–7 scale (role-aware). Judges prime-peak QUALITY, not
//      fame/trophies/club size; it orders quality but does NOT dictate attribute shape.
//
// Reconciled 2026-07-09 from the DECLARED calibration specs (skills/squad-scout/*):
//   • ★ ladder + per-skill 7.0 exemplars  ← skills/squad-scout/attribute-rate.md
//   • SS scale + role reference names      ← skills/squad-scout/rubric.md
// Where the old inline text in lib/review.ts / d23 / d24 / d30 disagreed with the specs, the specs
// win (see DEVPLAN.md "D48-5"). Notably: review.ts's "3.5 = lower-half top-flight" and
// "3.0 = semi-pro" were replaced by attribute-rate.md's "3.5 = second-tier starter" and
// "3.0 = lower-division level"; "semi-pro" belongs to the SS floor, not to the ★ ladder. rubric.md
// only enumerates SS 5.0–7.0 (the curated pool); the 3.0–4.5 band below it is an operational
// extension for the expanded DB (d24/d30 agree on it) and lives HERE, not promoted into rubric.md.
//
// PURE: no DB, no network, no side effects. The text blocks are built FROM the structured arrays so
// the two can never drift (tests/anchors.test.ts enforces it).

import { CATEGORY_GROUPS } from './dna.ts'

export interface StarLevel {
  star: number
  meaning: string
}

// ★ 0.5–7.0 in half-steps. Meanings verbatim from attribute-rate.md's ★ ladder (the declared spec).
export const STAR_LADDER: StarLevel[] = [
  { star: 7.0, meaning: 'among the best ever at this skill' },
  { star: 6.5, meaning: 'world-class; a perennial best-in-the-world at it' },
  { star: 6.0, meaning: 'elite / top-international level' },
  { star: 5.5, meaning: 'very good top-flight (clearly above average in a top league)' },
  { star: 5.0, meaning: 'good top-flight starter' },
  { star: 4.5, meaning: 'dependable top-flight / strong second-tier' },
  { star: 4.0, meaning: 'average top-flight / good second-tier pro' },
  { star: 3.5, meaning: 'second-tier starter / fringe top-flight' },
  { star: 3.0, meaning: 'lower-division level (a clear weakness for a top player)' },
  { star: 2.5, meaning: 'below pro standard at it' },
  { star: 2.0, meaning: 'poor' },
  { star: 1.5, meaning: 'very poor' },
  { star: 1.0, meaning: 'barely does it' },
  { star: 0.5, meaning: 'absent' },
]

// Per-skill 7.0 exemplars (attribute-rate.md §"Per-skill reference anchors"). Keyed by the real
// sub-attribute names from src/fields/dna.ts. 7.0 = best-ever AT THAT SKILL — anchor a rating to the
// nearest exemplar for that one skill. Not every sub-attribute has a named exemplar (some anchor to
// an archetype, e.g. "a disciplined system player") — those are left out of the map deliberately.
export const SKILL_ANCHORS: Record<string, string> = {
  // technical
  ballControl: 'Maradona, Messi, Ronaldinho',
  dribbling: 'Maradona, Messi, Ronaldinho',
  finishing: 'R9, Van Basten, Inzaghi',
  longShots: 'Del Piero, Hagi, R. Carlos',
  shortPassing: 'Xavi, Pirlo, Kroos',
  longPassing: 'Xavi, Pirlo, Kroos',
  crossing: 'Beckham, Giggs',
  heading: 'Vieri, Bierhoff',
  tackling: 'Cannavaro, Gattuso, Maldini',
  sliding: 'Cannavaro, Gattuso, Maldini',
  // physical
  pace: 'R9, Mbappé',
  acceleration: 'R9, Mbappé',
  agility: 'Messi, Maradona',
  balance: 'Maradona, Messi',
  strength: 'Vieira, Vidić, Drogba',
  stamina: 'Vieira, Lampard',
  elevation: 'Vieri, Ronaldo (CR7)',
  robustness: 'Vieira, Vidić, Drogba',
  // mental
  composure: 'Baresi, Zidane',
  workRate: 'Gattuso, Park',
  leadership: 'Maldini, Baresi',
  flair: 'Ronaldinho, Totti',
  determination: 'Gattuso, Vidić',
  aggression: 'Gattuso, Vidić',
  bravery: 'Gattuso, Vidić',
  thinkingSpeed: 'Iniesta, Xavi',
  // tactical
  positioning: 'Maldini, Nesta',
  marking: 'Maldini, Nesta',
  offTheBall: 'Inzaghi, Raúl',
  anticipation: 'Baresi, Cannavaro',
  vision: 'Pirlo, Riquelme, Zidane',
  decisions: 'Xavi, Pirlo',
  gameReading: 'Beckenbauer, Xavi',
  // goalkeeping
  reflexes: 'Yashin, Buffon',
  shotStopping: 'Yashin, Buffon',
  handling: 'Zoff',
  oneOnOnes: 'Schmeichel',
  // intangibles
  naturalFitness: 'Maldini (played to 40)',
  injuryResistance: 'Maldini',
  consistency: 'Maldini, Buffon',
}

export interface SsLevel {
  ss: number
  meaning: string
  refs?: string // role-aware reference names (GK · DEF · MID · FW) from rubric.md's table
}

// statureScore 1–7 (half-steps). 5.0–7.0 verbatim from rubric.md's declared table; 3.0–4.5 is the
// operational extension for the expanded DB (rubric.md's curated pool is ≥5.0). Role reference names
// per level are carried so the model anchors to the same-role example at its prime.
export const SS_SCALE: SsLevel[] = [
  { ss: 7.0, meaning: 'Olympus — the greatest ever, any position', refs: 'GK Yashin/Buffon · DEF Maldini/Beckenbauer · MID Zidane/Cruyff · FW Maradona/Pelé/Messi' },
  { ss: 6.5, meaning: "historic great — Ballon d'Or-level ability, even if never won", refs: 'GK Casillas/Zoff · DEF Nesta/Cannavaro · MID Pirlo/Nedvěd · FW Batistuta/Ronaldinho' },
  { ss: 6.0, meaning: 'top-world quality — elite for years (a Champions League winner + national-team starter), even without trophies or at a small club', refs: 'GK Toldo/Peruzzi · DEF Thuram/Cafu · MID Seedorf/Verón · FW Crespo/Di Natale' },
  { ss: 5.5, meaning: 'high quality — top-flight starter / multi-time capocannoniere + national team', refs: 'GK Abbiati/Frey · DEF Materazzi/Panucci · MID Albertini/Conte · FW Montella/Di Vaio' },
  { ss: 5.0, meaning: 'good quality — a capocannoniere / top-league starter with caps', refs: 'GK Antonioli/Marchegiani · DEF Ferrara/Córdoba · MID Doni/Di Biagio · FW Hübner/Lucarelli' },
  { ss: 4.5, meaning: 'solid pro / strong second-tier' },
  { ss: 4.0, meaning: 'average top-flight pro' },
  { ss: 3.5, meaning: 'second-tier starter' },
  { ss: 3.0, meaning: 'lower-division / semi-pro' },
]

// ── Calibration line (D48-5): ±0.5 is variance, not error — the recurring over-correction bug ─────
export const VARIANCE_CALIBRATION =
  'A gap of ±0.5 between two comparable players is NORMAL variance — leave it alone. Only move a ' +
  'value when the evidence clearly places it on a DIFFERENT rung of the ladder.'

// The three canonical exemplars kept in the 7.0 line for continuity (older prompts anchored on
// "Pirlo passing · R9 finishing · Maldini marking"); the full per-skill map is SKILL_ANCHORS.
const STAR_7_EXEMPLARS =
  'at 7.0 anchor to the best-ever AT THAT ONE SKILL — Pirlo passing · R9 finishing · Maldini marking · ' +
  'Yashin reflexes · Maradona/Messi dribbling · Zidane/Pirlo vision.'

function fmtStar(l: StarLevel): string {
  return `- ${l.star.toFixed(1)} = ${l.meaning}`
}

function fmtSs(l: SsLevel): string {
  return `- ${l.ss.toFixed(1)} = ${l.meaning}${l.refs ? ` [${l.refs}]` : ''}`
}

// Prompt-injectable ★ ladder. Built from STAR_LADDER so text and data can't drift.
export const STAR_LADDER_TEXT = [
  'UNIVERSAL SUB-ATTRIBUTE SCALE (★ 0.5–7.0, half-steps) — anchor each value to a football LEVEL, the',
  "SAME for everyone (one skill, one number: Ronaldo's shortPassing 5 and a journeyman's shortPassing",
  '5 are the same passing, even though Ronaldo is the greater player):',
  ...STAR_LADDER.map(fmtStar),
  STAR_7_EXEMPLARS,
  VARIANCE_CALIBRATION,
].join('\n')

// Prompt-injectable statureScore scale.
export const SS_SCALE_TEXT = [
  'STATURE SCORE (SS 1–7, half-steps) — holistic prime-peak QUALITY: judge what the player could DO at',
  'his apex (primeYear), NOT fame, trophies or club size. Role-aware: a 7 winger and a 7 centre-back',
  'have totally different attribute profiles — SS orders quality, it does NOT dictate attribute shape.',
  ...SS_SCALE.map(fmtSs),
  'Use half-points freely; the curated pool sits ~5–7.',
].join('\n')

// ── G97g: a goalkeeper's keeping follows his stature ────────────────────────────────────────────────────────────────────
// A keeper's keeping is the mean of his six core keeping attributes. On the DB's keepers it rises half a star a stature step
// (tier medians in 2026-12: 5.6 at stature 4, 6.1 at 5, 6.3 at 6, 7.0 at 7), as an outfielder's best skills rise (a
// centre-back's marking, tackling and positioning 5.5 at stature 4, 6.5 at 6.5). G97g reads a keeper against this level.
export const GK_CORE = ['reflexes', 'shotStopping', 'handling', 'aerialCommand', 'gkPositioning', 'oneOnOnes'] as const

/** The keeping a keeper of this stature holds on the DB's scale: 5.5 at stature 4, half a star more a stature step. */
export const gkKeepingForStature = (stature: number): number => 5.5 + 0.5 * (stature - 4)

const GK_TEN: readonly string[] = CATEGORY_GROUPS.goalkeeping
const EPS = 1e-9
const clampStar = (v: number) => Math.max(0.5, Math.min(7, v))
const onGrid = (v: unknown, lo: number): v is number => typeof v === 'number' && v >= lo && v <= 7 && Number.isInteger(v * 2)

/** The mean of the six core keeping attributes, or null when one is missing. */
export function keepingOf(k: Record<string, unknown>): number | null {
  const vals = GK_CORE.map((a) => k[a])
  if (!vals.every((v): v is number => typeof v === 'number')) return null
  return vals.reduce((a, b) => a + b, 0) / vals.length
}

/**
 * The ten goalkeeping attributes moved together by the fewest half-steps that bring the mean of the six core into the band
 * from a quarter of a star under the level of stature `lo` to a quarter over the level of `hi` (or closest to it), each held
 * between 0.5 and 7.0. A shape already in the band does not move.
 */
export function levelTo(attrs: Record<string, number>, lo: number, hi = lo): Record<string, number> {
  const bottom = gkKeepingForStature(lo) - 0.25, top = gkKeepingForStature(hi) + 0.25
  let best: { dist: number; out: Record<string, number> } | null = null
  for (let k = 0; k <= 26; k++) {
    for (const step of k === 0 ? [0] : [k, -k]) {
      const out = Object.fromEntries(GK_TEN.map((a) => [a, clampStar(attrs[a] + step * 0.5)]))
      const m = keepingOf(out) ?? 0
      const dist = m < bottom - EPS ? bottom - m : m > top + EPS ? m - top : 0
      if (!best || dist < best.dist - EPS) best = { dist, out }
    }
    if (best && best.dist === 0) break
  }
  return best!.out
}

/**
 * G97h: a keeper's ten goalkeeping attributes set on the keeping level of `stature` by `levelTo`, the rule G97g applied to
 * every keeper in the DB, for a script that rates a keeper or moves his stature. Returns the ten, or nothing when the stature
 * is off the 1–7 half-step grid or one of the ten is missing or off the 0.5–7.0 grid: a value out of range is left for the
 * validation to refuse, never clamped onto the scale here.
 */
export function levelKeeper(row: Record<string, unknown>, stature: unknown): Record<string, number> {
  if (!onGrid(stature, 1) || !GK_TEN.every((a) => onGrid(row[a], 0.5))) return {}
  return levelTo(Object.fromEntries(GK_TEN.map((a) => [a, row[a] as number])), stature)
}

/** What a script writes to a player once a keeper's keeping is set on his level (G97i). */
export interface KeeperWrite {
  /** The values to write: the script's own, with a keeper's goalkeeping attributes the level moved replaced. */
  data: Record<string, number>
  /** Each goalkeeping attribute the level moved: [the value the write would have left, the value written]. */
  levelled: Record<string, [number, number]>
  /** The stature the row holds after the write, for a keeper; null for an outfielder. */
  stature: number | null
  /** Set when a keeper cannot be levelled (his stature or one of his ten missing or off the grid): the write is refused. */
  refused?: string
}

/**
 * G97i: the write of a script that sets a player's values or stature from what it holds, made over the player's current
 * row. A keeper's ten goalkeeping attributes, his row's merged with `data`, go on the level of the stature the row holds
 * after the write (`levelKeeper`), with their shape kept; an outfielder's `data` is returned as it is.
 */
export function keeperWrite(row: Record<string, unknown>, data: Record<string, number>): KeeperWrite {
  if (row.role !== 'P') return { data, levelled: {}, stature: null }
  const merged: Record<string, unknown> = { ...row, ...data }
  const stature = merged.statureScore
  const level = levelKeeper(merged, stature)
  if (!Object.keys(level).length) {
    return { data, levelled: {}, stature: typeof stature === 'number' ? stature : null, refused: `keeper not levelled: stature ${JSON.stringify(stature ?? null)} or a goalkeeping value missing or off the grid` }
  }
  const out = { ...data }
  const levelled: Record<string, [number, number]> = {}
  for (const a of GK_TEN) {
    if (level[a] === merged[a]) continue
    out[a] = level[a]
    levelled[a] = [merged[a] as number, level[a]]
  }
  return { data: out, levelled, stature: stature as number }
}

// A keeper's stature read from his record, on SS_SCALE's levels (G97g, decided by Claude from the calibration's pages).
export const GK_STATURE_LEVELS: { ss: number; record: string }[] = [
  { ss: 6.5, record: "one of the world's best keepers of his time, and it takes both: years as his national team's first choice, and the European Cup, a World Cup or a continental title won as the starter or a podium of the world's best goalkeeper awards" },
  { ss: 6.0, record: "an elite keeper of his time: a great club's starter who won the European Cup or other European titles but was not his national team's first choice for years, or a leading football nation's starter at World Cups and continental championships" },
  { ss: 5.5, record: 'years as the starter of a leading club of a major league, with league titles or caps, short of the elite' },
  { ss: 5.0, record: 'eight top-flight seasons or more as the starter at good clubs, with few caps' },
  { ss: 4.5, record: "a few top-flight seasons as the starter, or many at lesser clubs; a strong second-tier keeper; a great club's long-time backup" },
  { ss: 4.0, record: 'an average top-flight keeper or a backup' },
]

export const GK_KEEPING_TEXT = [
  `GOALKEEPING AND STATURE IN THIS DATABASE: a keeper's keeping is the mean of his six core attributes (${GK_CORE.join(', ')}).`,
  `It follows his stature: ${[4, 4.5, 5, 5.5, 6, 6.5, 7].map((s) => `${gkKeepingForStature(s).toFixed(2)} at stature ${s.toFixed(1)}`).join(', ')}.`,
  'His own strengths and weaknesses spread the ten attributes around that level by half a star or a star. Of two keepers of',
  'the same era, the one of higher stature does not keep worse; 7.0 at a keeping attribute is for the few best at it in history.',
  "A KEEPER'S STATURE from his record (a backup's medals weigh little; the honours listed count a backup's medals too):",
  ...GK_STATURE_LEVELS.map((l) => `- ${l.ss.toFixed(1)} = ${l.record}`),
].join('\n')

// Optional fuller per-skill exemplar block (some scripts want more than the three canonical names).
export const SKILL_ANCHORS_TEXT = [
  'PER-SKILL 7.0 EXEMPLARS (best-ever AT THAT SKILL — anchor to the nearest for the skill you rate):',
  ...Object.entries(SKILL_ANCHORS).map(([skill, names]) => `- ${skill}: ${names}`),
].join('\n')

// ── 3. COACH_SCALE — a head coach's stars (G22, design point 2; G90c) ───────────────────────────────────────────────────
// G22's levels (Paolo, 2026-11-09 and 2026-11-18; anchors 2026-11-24) put every coach of the almanac between 5 and 7. G90c
// (Paolo, 2026-11-30: "non sono sicuro che Cruyff fosse meglio di Capello") spreads them: a 7 for a handful, 6.5–6 for the
// other great ones, most between 2.5 and 4.5. The half-steps between the levels are the rating's. A coach is judged on his
// record as a head coach alone, so a great player earns no star for it, and the prompt carries no count of Wikipedia editions.
export interface CoachLevel {
  stars: number
  meaning: string
  anchors?: string
}

export const COACH_SCALE: CoachLevel[] = [
  { stars: 7.0, meaning: 'the handful of the greatest head coaches of all time: decades of winning at the top', anchors: 'Alex Ferguson, Rinus Michels, Carlo Ancelotti, Pep Guardiola' },
  { stars: 6.5, meaning: 'league titles in more than one decade or country, and the European Cup or a World Cup', anchors: 'Fabio Capello, José Mourinho, Marcello Lippi, Giovanni Trapattoni' },
  { stars: 6.0, meaning: 'the European Cup or a World Cup, or a long run of league titles at a great club', anchors: 'Arrigo Sacchi, Johan Cruyff, Ottmar Hitzfeld, Béla Guttmann' },
  { stars: 5.5, meaning: 'several major trophies: league titles at the top, a continental cup, a nation to a major final', anchors: 'Guus Hiddink, Otto Rehhagel, Rafael Benítez' },
  { stars: 5.0, meaning: 'a top-division league title and other national or continental honours', anchors: 'Claudio Ranieri, Vujadin Boškov' },
  { stars: 4.0, meaning: 'a long top-division career with a national title or cup, or a national team at several tournaments', anchors: 'Osvaldo Bagnoli, Guy Roux' },
  { stars: 3.0, meaning: 'a long top-division career without a major title', anchors: 'Carlo Mazzone, Sam Allardyce' },
  { stars: 2.0, meaning: '2 or less: a few top-division seasons, caretakers and lower divisions' },
]

function fmtCoach(l: CoachLevel): string {
  return `- ${l.stars.toFixed(1)} = ${l.meaning}${l.anchors ? ` [${l.anchors}]` : ''}`
}

// Prompt-injectable coach scale. Built from COACH_SCALE so text and data can't drift.
export const COACH_SCALE_TEXT = [
  "COACH STARS (0.5–7.0, half-steps) — a head coach's record alone, in charge of clubs and national teams: what he won,",
  'where and at what level, how long he lasted, how far his teams went at tournaments, judged across eras and countries.',
  'His fame and his playing career earn no star. Most head coaches with a long top-division career sit between 2.5 and 4.5;',
  '6.0 and more is for the great ones only. Between two coaches of close honours, the one who won the finals and the title',
  'races they met in ranks higher. A way of playing that others took up earns no star beyond what it won. Anchors:',
  ...COACH_SCALE.map(fmtCoach),
  'Place a coach between two anchors with a half-step.',
].join('\n')
