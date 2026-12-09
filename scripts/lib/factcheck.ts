// D49-2 — the pure, DB-free, network-free core of the Wikidata identity fact-check.
// factcheck-wikidata.mts (fetch + cache + orchestrate) and factcheck-apply.mts (guarded write) are
// the thin IO wrappers; every PARSE and every COMPARATOR decision lives here so it can be
// unit-tested on recorded fixture claims with no DB and no network (like validate.ts / audit.ts).
//
// Two families:
//   1. PARSERS — normalize the raw `wbgetentities` claim objects into small typed shapes
//      (PlayerClaims, TeamInfo). Tested against a recorded raw entity fixture.
//   2. COMPARATORS — decide, per field, one of {fix (HIGH confidence), ambiguous, ok, skip} from
//      the normalized claims + the DB value. HIGH confidence is deliberately narrow (see each fn):
//      the fixes queue is applied by a rule-ignoring agent in D50, so a false HIGH is expensive.
//
// Evidence tiers, per the D49 header: Wikidata beats LLM; airtight-and-dated beats fuzzy. Anything
// not airtight goes to the ambiguous queue WITH a reason, never to fixes.
// Copied from Football Reborn's editor (editor/scripts/lib/factcheck.ts); the queues it routes to are files under scripts/out/.

/** A name folded for comparison: no accents, lowercase, single spaces. */
export function fold(s: unknown): string {
  if (s == null) return ''
  return String(s).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** A birth date Wikidata holds wrongly: the year it gives, and the year the sources give. Add a line when you find one. */
export const WIKIDATA_BIRTH_ERRORS: { qid: string; wikidata: number; year: number; why: string }[] = [
  { qid: 'Q6100150', wikidata: 1969, year: 1989, why: 'en, es and it Wikipedia give 14 October 1989; Wikidata P569 has 1969, and his senior career runs from 2008' },
]

/** The year a Wikidata birth claim stands for: the sources' year when the claim is a known error, else the claim's. */
export function correctedBirthYear(qid: string | undefined, year: number | null): number | null {
  const known = WIKIDATA_BIRTH_ERRORS.find((entry) => entry.qid === qid && entry.wikidata === year)
  return known ? known.year : year
}

// ── normalized shapes ─────────────────────────────────────────────────────────
export type TeamKind = 'club' | 'national' | 'other'
export type PosGroup = 'GK' | 'DEF' | 'MID' | 'FWD'

export interface P54Entry {
  teamQid: string
  claimId: string
  startYear: number | null // P580 (year component), null when the qualifier is absent
  endYear: number | null // P582
  rank: string // 'preferred' | 'normal' | 'deprecated'
}

export interface PlayerClaims {
  qid: string
  birthYear: number | null // P569, non-deprecated, best precision
  birthPrecision: number | null // Wikidata time precision (9=year, 10=month, 11=day)
  birthRank: string | null
  birthClaimId: string | null
  p54: P54Entry[]
  positionQids: string[] // P413
  citizenshipQids: string[] // P27
}

export interface TeamInfo {
  qid: string
  kind: TeamKind
  label: string
  countryQid?: string // for national teams: P1532 (country for sport) or P17
  countryName?: string // resolved DB-country name for that countryQid (filled by the orchestrator)
}

// ── comparator verdicts ─────────────────────────────────────────────────────────
export type Verdict = 'fix' | 'ambiguous' | 'ok' | 'skip'
export interface Evidence {
  qid: string
  claimId?: string
  qualifiers?: Record<string, unknown>
}
export interface CompareResult {
  verdict: Verdict
  field: FactField
  current: unknown
  proposed?: unknown
  evidence?: Evidence
  reason?: string
}
export type FactField = 'club' | 'birthYear' | 'nationality' | 'role'

/**
 * G22a: where a fact lives. The person holds the birth year and the nationality, the player profile the club and the
 * role; a queue line keys both by the player id, so lines written before the switch apply as they are.
 */
export function factCollection(field: FactField): 'people' | 'players' {
  return field === 'birthYear' || field === 'nationality' ? 'people' : 'players'
}

// ── raw Wikidata entity typing (subset we read) ─────────────────────────────────
export interface RawSnak {
  snaktype?: string
  datavalue?: { value?: any }
}
export interface RawClaim {
  id?: string
  rank?: string
  mainsnak?: RawSnak
  qualifiers?: Record<string, Array<{ datavalue?: { value?: any } }>>
}
export interface RawEntity {
  id?: string
  labels?: Record<string, { value?: string }>
  aliases?: Record<string, Array<{ value?: string }>>
  claims?: Record<string, RawClaim[]>
  sitelinks?: Record<string, { title?: string }>
}

// ── class QIDs (Wikidata P31 "instance of") ─────────────────────────────────────
// Association-football club/team classes seen on real club entities. Q476028 ("association football
// club", used by e.g. Real Madrid, Milan, Man Utd) + Q103229495 ("men's association football team",
// how multi-sport clubs like FC Barcelona are typed). National teams are matched FIRST (below), so a
// national side that also carries Q103229495 is still classified national, never club.
export const CLUB_CLASS_QIDS = new Set(['Q476028', 'Q103229495'])
// National-team classes (men's / women's / generic). A team is ALSO treated as national when it
// carries P1532 "country for sport" (a strong national-team signal), see classifyTeam.
export const NATIONAL_CLASS_QIDS = new Set([
  'Q6979593', // national association football team
  'Q135408445', // men's national association football team
  'Q1194951', // women's national association football team
])
// D96-4a: Wikidata's P31 club/national class does not distinguish a reserve or youth side from the
// senior team — a reserve XI is `instance of` "association football club" exactly like the first
// team, and a youth national side carries P1532 exactly like the senior one. Left unfiltered, a
// player whose ONLY dated P54 span at primeYear happens to be a reserve/youth side produces a HIGH
// "fix" pointing at the wrong team (a live sample proposed "FC Bayern Munich II" for one player).
// This regex mirrors the one already proven in d80-harvest-appearances.mts's pass 3c SPARQL filter
// (written to fix the same Jeando Fuchs case — a France U-19 cap alone tipping his nationality) —
// same marker set, kept as one JS regex here since there is no shared-constant precedent between
// the two files (SPARQL vs TS) worth introducing for a single reused string.
const RESERVE_YOUTH_TEAM_RE = /\b(ii|b)\b|\bu-?(1[6-9]|2[0-3])\b|reserves?\b|youth\b|academy\b|jong\b|under-|olympic|amateur|schoolboy/i

// Fast-path position QIDs (their labels are stable); everything else is classified by fetched label.
export const POSITION_QID_GROUP: Record<string, PosGroup> = {
  Q201330: 'GK', // goalkeeper
  Q193592: 'MID', // midfielder
  Q280658: 'FWD', // forward
}

// ── small helpers ─────────────────────────────────────────────────────────────
export const yearFromTime = (time: unknown): number | null => {
  if (typeof time !== 'string') return null
  // Wikidata time is like "+1962-01-01T00:00:00Z" (leading + for CE, - for BCE).
  const m = /^([+-])(\d{1,})-/.exec(time)
  if (!m) return null
  const y = Number(m[2])
  if (!Number.isFinite(y)) return null
  return m[1] === '-' ? -y : y
}

// ── PARSERS ─────────────────────────────────────────────────────────────────────

// P569 → best birth date. Skips deprecated ranks; prefers 'preferred' rank, then better precision. A date Wikidata holds
// wrongly (WIKIDATA_BIRTH_ERRORS in legend-years.ts, G35) reads as the year the sources give.
export function parseBirth(entity: RawEntity): {
  year: number | null
  precision: number | null
  rank: string | null
  claimId: string | null
} {
  const claims = entity.claims?.P569 ?? []
  let best: { year: number | null; precision: number | null; rank: string; claimId: string | null } | null = null
  for (const c of claims) {
    if (c.rank === 'deprecated') continue
    const v = c.mainsnak?.datavalue?.value
    if (!v || typeof v !== 'object') continue
    const year = yearFromTime((v as any).time)
    const precision = typeof (v as any).precision === 'number' ? (v as any).precision : null
    const cand = { year, precision, rank: c.rank ?? 'normal', claimId: c.id ?? null }
    if (!best) best = cand
    else {
      const rankScore = (r: string) => (r === 'preferred' ? 2 : r === 'normal' ? 1 : 0)
      if (rankScore(cand.rank) > rankScore(best.rank)) best = cand
      else if (rankScore(cand.rank) === rankScore(best.rank) && (cand.precision ?? 0) > (best.precision ?? 0)) best = cand
    }
  }
  if (!best) return { year: null, precision: null, rank: null, claimId: null }
  return { ...best, year: correctedBirthYear(entity.id, best.year) }
}

// P54 → normalized membership entries (deprecated ranks kept out of `spanning` by the comparators,
// but retained here so callers can see everything; the comparators filter on rank themselves).
export function parseP54(entity: RawEntity): P54Entry[] {
  const out: P54Entry[] = []
  for (const c of entity.claims?.P54 ?? []) {
    const teamQid = c.mainsnak?.datavalue?.value?.id
    if (typeof teamQid !== 'string') continue
    const startYear = yearFromTime(c.qualifiers?.P580?.[0]?.datavalue?.value?.time)
    const endYear = yearFromTime(c.qualifiers?.P582?.[0]?.datavalue?.value?.time)
    out.push({ teamQid, claimId: c.id ?? '', startYear, endYear, rank: c.rank ?? 'normal' })
  }
  return out
}

export const mainIds = (entity: RawEntity, prop: string): string[] => {
  const out: string[] = []
  for (const c of entity.claims?.[prop] ?? []) {
    if (c.rank === 'deprecated') continue
    const id = c.mainsnak?.datavalue?.value?.id
    if (typeof id === 'string') out.push(id)
  }
  return out
}

export function parsePlayerClaims(qid: string, entity: RawEntity): PlayerClaims {
  const b = parseBirth(entity)
  return {
    qid,
    birthYear: b.year,
    birthPrecision: b.precision,
    birthRank: b.rank,
    birthClaimId: b.claimId,
    p54: parseP54(entity),
    positionQids: [...new Set(mainIds(entity, 'P413'))],
    citizenshipQids: [...new Set(mainIds(entity, 'P27'))],
  }
}

// Classify a team entity from its P31 (instance of) + P1532 (country for sport) presence.
export function classifyTeam(entity: RawEntity): { kind: TeamKind; label: string; countryQid?: string } {
  const label = entity.labels?.en?.value ?? entity.id ?? ''
  const p31 = new Set(mainIds(entity, 'P31'))
  const p1532 = mainIds(entity, 'P1532')
  const p17 = mainIds(entity, 'P17')
  // D96-4a-2: P1532 ("country for sport") is NOT national-team-exclusive in live Wikidata data —
  // real single-sport football clubs carry it too (found live: Hibernian F.C. → Q22 Scotland,
  // Újpest FC → Q28 Hungary, FC Ordabasy → Q232 Kazakhstan, all still P31=Q476028 "association
  // football club"). Trusting P1532 unconditionally as a national override let a club spell alone
  // produce a confident wrong nationality (Ricardo Vaz Tê's Hibernian spell → "fix" to Scotland,
  // surfaced once the reserve/youth filter above removed the genuine competing Portugal entries
  // that used to mask it via the multi-country ambiguity tie-break). P31=Q476028 (the single-sport
  // club class — never legitimately used for a national team entity) now wins outright; P1532 is
  // still trusted for Q103229495 ("men's association football team"), which real national-team
  // entities also carry (see the natAlsoTeam fixture case) alongside real multi-sport clubs.
  const p31UnambiguousClub = p31.has('Q476028')
  const p31National = [...p31].some((q) => NATIONAL_CLASS_QIDS.has(q))
  if (p31National) return { kind: 'national', label, countryQid: p1532[0] ?? p17[0] }
  if (p1532.length > 0 && !p31UnambiguousClub) return { kind: 'national', label, countryQid: p1532[0] ?? p17[0] }
  if ([...p31].some((q) => CLUB_CLASS_QIDS.has(q))) return { kind: 'club', label }
  return { kind: 'other', label }
}

// Classify a P413 position by its (fetched) English label. Keyword-based; unknown → null.
export function positionGroupFromLabel(label: string): PosGroup | null {
  const s = fold(label)
  if (!s) return null
  if (/goalkeeper|keeper/.test(s)) return 'GK'
  if (/forward|striker|winger|wing\b|attacker/.test(s)) return 'FWD'
  if (/midfield/.test(s)) return 'MID'
  if (/back|defender|defence|defense|libero|sweeper|fullback/.test(s)) return 'DEF'
  return null
}

// ── token-aware club label matching (reuse of the D49-1 fold + token approach) ──
// TRUE ⇒ the two names are "the same club" and NOT a mismatch. Deliberately generous (substring or
// a shared significant token counts as a match) so the club comparator errs toward NOT flagging —
// "Manchester United" vs "United" must never read as a mismatch. Errs to false-negative, never
// false-positive, because a false HIGH club fix is applied unattended in D50.
export function clubLabelMatches(dbName: unknown, wdLabel: unknown): boolean {
  const a = fold(dbName)
  const b = fold(wdLabel)
  if (!a || !b) return false
  if (a === b) return true
  if (a.includes(b) || b.includes(a)) return true
  const ta = a.split(' ').filter((t) => t.length >= 4)
  const tb = new Set(b.split(' ').filter((t) => t.length >= 4))
  return ta.some((t) => tb.has(t))
}

// ── club name → existing club id resolution (D73) ──────────────────────────
// resolveUpdate()'s club branch used to do a SINGLE exact-fold lookup, refusing (as
// 'unmapped', never applied) any proposed name not byte-identical to a DB club's
// name/longName after fold() — e.g. "Tottenham Hotspur" vs the DB's stored "Tottenham". A sample
// of 413 apply-time refusals found 230 (56%) would resolve safely and uniquely; the rest were
// genuinely ambiguous (youth/reserve/women's-team collisions) or had no DB row at all.
// clubLabelMatches() above already does fuzzy matching but is deliberately loose (raw substring,
// erring toward NOT flagging a mismatch) for the DETECTOR side — unsafe to reuse for RESOLUTION,
// where a false match silently writes the wrong club id rather than just missing a flag (confirmed:
// folded "porto" is a literal substring of Polish/Czech "sportowy"/"sportovni"). This resolver
// escalates through progressively looser tiers, each re-checked, and only ever auto-resolves on a
// UNIQUE candidate — word-boundary-anchored, never raw substring; ambiguous otherwise, same as
// before. Never creates a club (unchanged from the old behavior — that stays d29's job alone).
const LEGAL_ENTITY_TOKENS = /\b(fc|afc|cf|ac|sc|as|sad|spa)\b\.?|^\d+\.\s*/gi
function stripLegalEntity(name: string): string {
  return fold(name).replace(LEGAL_ENTITY_TOKENS, ' ').replace(/\s+/g, ' ').trim()
}
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
function wordBoundaryContains(haystack: string, needle: string): boolean {
  if (!needle) return false
  return new RegExp(`\\b${escapeRegex(needle)}\\b`).test(haystack)
}
export type ClubRow = { id: number; name?: string | null; longName?: string | null }
export type ClubResolution = { id: number } | { id: null; ambiguous?: true; candidates?: string[] }
export function resolveClubId(proposed: unknown, clubs: ClubRow[]): ClubResolution {
  const exact = fold(proposed)
  if (!exact) return { id: null }
  for (const c of clubs) {
    if (fold(c.name) === exact || (c.longName != null && fold(c.longName) === exact)) return { id: c.id }
  }
  const stripped = stripLegalEntity(String(proposed))
  if (stripped && stripped !== exact) {
    for (const c of clubs) {
      if ((c.name && stripLegalEntity(c.name) === stripped) || (c.longName && stripLegalEntity(c.longName) === stripped)) {
        return { id: c.id }
      }
    }
  }
  const matches = clubs.filter((c) => {
    const n = c.name ? stripLegalEntity(c.name) : ''
    const ln = c.longName ? stripLegalEntity(c.longName) : ''
    return (n && (wordBoundaryContains(stripped, n) || wordBoundaryContains(n, stripped))) ||
      (ln && (wordBoundaryContains(stripped, ln) || wordBoundaryContains(ln, stripped)))
  })
  if (matches.length === 1) return { id: matches[0].id }
  if (matches.length > 1) return { id: null, ambiguous: true, candidates: matches.map((c) => c.name || c.longName || '').filter(Boolean) }
  return { id: null }
}

// ── COMPARATORS ─────────────────────────────────────────────────────────────────

// Prime club: HIGH confidence ONLY when EXACTLY ONE club-kind P54 membership, dated (has a start
// qualifier) and spanning primeYear, exists — no other club spans, no unclassified team spans — and
// its label clearly differs from the DB club. Everything else → ambiguous with a reason.
export function comparePrimeClub(
  claims: PlayerClaims,
  primeYear: number | null,
  dbClubName: unknown,
  teams: Map<string, TeamInfo>,
): CompareResult {
  const field: FactField = 'club'
  const current = dbClubName ?? null
  if (primeYear == null || !Number.isFinite(primeYear))
    return { verdict: 'skip', field, current, reason: 'no primeYear' }

  const spanning = claims.p54.filter(
    (e) =>
      e.rank !== 'deprecated' &&
      e.startYear != null &&
      e.startYear <= primeYear &&
      (e.endYear == null || e.endYear >= primeYear),
  )
  const kindOf = (q: string): TeamKind => teams.get(q)?.kind ?? 'other'
  const labelOf = (q: string): string => teams.get(q)?.label ?? q
  const clubsAll = spanning.filter((e) => kindOf(e.teamQid) === 'club')
  const others = spanning.filter((e) => kindOf(e.teamQid) === 'other')
  const clubs = clubsAll.filter((e) => !RESERVE_YOUTH_TEAM_RE.test(labelOf(e.teamQid)))
  const reserveOnly = clubsAll.filter((e) => RESERVE_YOUTH_TEAM_RE.test(labelOf(e.teamQid)))

  if (clubs.length === 0 && reserveOnly.length > 0)
    return { verdict: 'ambiguous', field, current, reason: 'only reserve/youth-team membership spans primeYear — needs senior-club confirmation' }
  if (clubs.length === 0) return { verdict: 'ambiguous', field, current, reason: 'no dated club membership spans primeYear' }
  if (clubs.length > 1) return { verdict: 'ambiguous', field, current, reason: `${clubs.length} club memberships span primeYear` }
  if (others.length > 0)
    return { verdict: 'ambiguous', field, current, reason: 'an unclassified team also spans primeYear (could be a club)' }

  const c = clubs[0]
  const label = teams.get(c.teamQid)?.label ?? c.teamQid
  const evidence: Evidence = { qid: claims.qid, claimId: c.claimId, qualifiers: { team: c.teamQid, start: c.startYear, end: c.endYear } }
  if (clubLabelMatches(dbClubName, label)) return { verdict: 'ok', field, current, proposed: label, evidence }
  return { verdict: 'fix', field, current, proposed: label, evidence }
}

// birthYear: HIGH confidence on ANY mismatch, provided the P569 claim is non-deprecated with at
// least year precision (>= 9). Missing WD year → skip. Imprecise (< 9) mismatch → ambiguous.
export function compareBirthYear(claims: PlayerClaims, dbBirthYear: unknown): CompareResult {
  const field: FactField = 'birthYear'
  const dbY = dbBirthYear == null ? null : Number(dbBirthYear)
  const current = dbY
  if (claims.birthYear == null) return { verdict: 'skip', field, current, reason: 'no P569 date' }
  const ev: Evidence = { qid: claims.qid, claimId: claims.birthClaimId ?? undefined, qualifiers: { precision: claims.birthPrecision, rank: claims.birthRank } }
  if ((claims.birthPrecision ?? 0) < 9) {
    if (dbY != null && dbY === claims.birthYear) return { verdict: 'ok', field, current, evidence: ev }
    return { verdict: 'ambiguous', field, current, proposed: claims.birthYear, evidence: ev, reason: `P569 precision ${claims.birthPrecision} < year` }
  }
  if (dbY == null) return { verdict: 'ambiguous', field, current, proposed: claims.birthYear, evidence: ev, reason: 'DB birthYear null' }
  if (dbY === claims.birthYear) return { verdict: 'ok', field, current, evidence: ev }
  return { verdict: 'fix', field, current, proposed: claims.birthYear, evidence: ev }
}

// Nationality: derive SPORTING nationality from national-team P54 entries. HIGH only when the
// national teams resolve to EXACTLY ONE DB country and it differs from the DB nationality. Multiple
// national countries, or an unresolved national country, or citizenship-only evidence → ambiguous,
// never HIGH.
export function compareNationality(
  claims: PlayerClaims,
  dbCountryName: unknown,
  teams: Map<string, TeamInfo>,
  citizenshipCountryName?: (qid: string) => string | undefined,
): CompareResult {
  const field: FactField = 'nationality'
  const current = dbCountryName ?? null
  const allNational = claims.p54.filter((e) => e.rank !== 'deprecated' && teams.get(e.teamQid)?.kind === 'national')
  // D96-4a: exclude youth/olympic/B-team sides — see RESERVE_YOUTH_TEAM_RE. A youth-only cap must
  // never carry the same weight as a senior cap (the Jeando Fuchs case: a France U-19 appearance
  // alone must not outvote a genuine Cameroon senior career).
  const nationalTeams = allNational.filter((e) => !RESERVE_YOUTH_TEAM_RE.test(teams.get(e.teamQid)?.label ?? ''))

  if (nationalTeams.length === 0 && allNational.length > 0)
    return { verdict: 'ambiguous', field, current, reason: 'only youth/olympic/B-team national-team membership — needs a senior cap' }
  if (nationalTeams.length === 0) {
    // No national-team evidence. Citizenship-only can only ever be ambiguous.
    if (citizenshipCountryName) {
      const cn = [...new Set(claims.citizenshipQids.map((q) => citizenshipCountryName(q)).filter(Boolean) as string[])]
      const differing = cn.filter((n) => fold(n) !== fold(dbCountryName))
      if (cn.length > 0 && differing.length > 0)
        return { verdict: 'ambiguous', field, current, proposed: differing[0], evidence: { qid: claims.qid, qualifiers: { via: 'P27 citizenship' } }, reason: 'citizenship-only evidence (P27), not sporting nationality' }
    }
    return { verdict: 'skip', field, current, reason: 'no national-team membership' }
  }

  const resolved = nationalTeams.map((e) => teams.get(e.teamQid)?.countryName)
  if (resolved.some((n) => n == null)) {
    const labels = nationalTeams.map((e) => teams.get(e.teamQid)?.label).filter(Boolean)
    return { verdict: 'ambiguous', field, current, evidence: { qid: claims.qid, qualifiers: { nationalTeams: labels } }, reason: 'national-team country not resolvable to a DB country (e.g. a historical/absent nation)' }
  }
  const countries = [...new Set(resolved as string[])]
  if (countries.length > 1)
    return { verdict: 'ambiguous', field, current, evidence: { qid: claims.qid, qualifiers: { countries } }, reason: `${countries.length} national-team countries` }

  const proposed = countries[0]
  const ev: Evidence = { qid: claims.qid, qualifiers: { via: 'national team P54 → country', nationalTeam: teams.get(nationalTeams[0].teamQid)?.label } }
  if (fold(proposed) === fold(dbCountryName)) return { verdict: 'ok', field, current, proposed, evidence: ev }
  return { verdict: 'fix', field, current, proposed, evidence: ev }
}

// Position group vs role: NO role conflict is ever HIGH — every P413↔role difference goes to
// ambiguous. Two reasons: (1) the Ribéry/Robben rule — wide attackers are F while Wikidata calls
// them midfielders, so a non-GK group difference must never demote a role; (2) the D49-2b Drenthe
// precedent — P413 carries NO date qualifiers, so even a GK-only P413 on an outfield player can
// reflect a late-career novelty stint (Royston Drenthe, career left-back, registered as a
// goalkeeper in 2021; Wikidata lists ONLY "goalkeeper"), which violates the rate-at-prime rule.
// The one live outfield→GK "fix" the D49-2 run produced was exactly that false positive.
export function comparePositionGroup(
  claims: PlayerClaims,
  role: unknown,
  positionGroups: Map<string, PosGroup | null>,
): CompareResult {
  const field: FactField = 'role'
  const current = role ?? null
  const roleGroup: Record<string, PosGroup> = { P: 'GK', D: 'DEF', M: 'MID', F: 'FWD' }
  const rg = typeof role === 'string' ? roleGroup[role] : undefined
  const wd = [...new Set(claims.positionQids.map((q) => positionGroups.get(q)).filter((g): g is PosGroup => g != null))]
  if (wd.length === 0) return { verdict: 'skip', field, current, reason: 'no resolvable P413 position' }
  const ev: Evidence = { qid: claims.qid, qualifiers: { p413Groups: wd, p413Qids: claims.positionQids } }

  const hasGk = wd.includes('GK')
  const hasOutfield = wd.some((g) => g !== 'GK')

  if (role === 'P') {
    if (hasGk) return { verdict: 'ok', field, current, evidence: ev }
    // DB says GK, Wikidata says outfield-only: real conflict but no determinate target role.
    return { verdict: 'ambiguous', field, current, evidence: ev, reason: 'DB role=GK but P413 is outfield-only; target outfield role (D/M/F) not determinable' }
  }

  // DB role is outfield (D/M/F)
  if (hasGk && !hasOutfield)
    return { verdict: 'ambiguous', field, current, proposed: 'P', evidence: ev, reason: 'P413 is goalkeeper-only but DB role is outfield — undated P413 can be a late-career novelty stint (Drenthe precedent), prime role needs human confirmation' }
  if (hasGk && hasOutfield)
    return { verdict: 'ambiguous', field, current, evidence: ev, reason: 'P413 mixes goalkeeper and outfield positions' }
  // outfield vs outfield: agreement or a non-GK group difference (Ribéry rule → ambiguous)
  if (rg && wd.includes(rg)) return { verdict: 'ok', field, current, evidence: ev }
  return { verdict: 'ambiguous', field, current, evidence: ev, reason: `P413 group(s) ${wd.join('/')} differ from role ${role} — outfield role never demoted from P413 (Ribéry/Robben rule)` }
}

// ── queue routing ─────────────────────────────────────────────────────────────
export interface FixLine {
  playerId: string
  knownAs: string
  field: FactField
  current: unknown
  proposed: unknown
  evidence: Evidence
}
export interface AmbiguousLine {
  playerId: string
  knownAs: string
  field: FactField
  current: unknown
  proposed?: unknown
  reason: string
  evidence?: Evidence
}

// Route a comparator result to (at most) one queue. `fix` → fixes (requires evidence + proposed);
// `ambiguous` → ambiguous (always carries a reason); `ok`/`skip` → neither.
export function routeResult(
  playerId: string,
  knownAs: string,
  r: CompareResult,
): { fix?: FixLine; ambiguous?: AmbiguousLine } {
  if (r.verdict === 'fix') {
    if (r.proposed == null || !r.evidence)
      return { ambiguous: { playerId, knownAs, field: r.field, current: r.current, reason: 'internal: fix missing proposed/evidence' } }
    return { fix: { playerId, knownAs, field: r.field, current: r.current, proposed: r.proposed, evidence: r.evidence } }
  }
  if (r.verdict === 'ambiguous')
    return { ambiguous: { playerId, knownAs, field: r.field, current: r.current, proposed: r.proposed, reason: r.reason ?? 'ambiguous', evidence: r.evidence } }
  return {}
}

// ── provenance-identity gate (D49-2b) ─────────────────────────────────────────
// The live D49-2 run exposed wrong provenance QIDs (Locatelli's QID resolved to "Tommy Joe
// Martins", b. 1986 — a different person entirely), so even a HIGH-confidence fix can corrupt the
// right field of the WRONG player. Before emitting ANY finding, verify the fetched entity IS the
// player, on two independent axes:
//   name — the folded entity label OR any folded alias must match the folded knownAs (exact,
//          whole-token, or ≥4-char substring containment either way) OR contain EVERY folded
//          lastName token (last_name is often multi-word: "Rodrigues Santos", "John Obi" — token
//          subset handles reordering and interposed names). Generous by design: over-matching only
//          weakens the gate toward 'ok'/'weak', never creates a false suspect.
//   year — the parsed P569 year must be within ±1 of the DB birthYear. A missing P569 (or an
//          unparseable DB year) FAILS the check: an identity we cannot confirm is not confirmed.
// Verdicts: both pass → 'ok' (findings flow normally); both fail → 'provenance-suspect' (the QID
// itself is wrong — ZERO findings are emitted; the player goes to the dedicated
// provenance-suspect.jsonl queue, D50 repair input); exactly one fails → 'identity-weak'
// (findings are kept but ALL routed to the ambiguous queue — safety without losing signal).
export type IdentityVerdict = 'ok' | 'identity-weak' | 'provenance-suspect'
export interface IdentityCheck {
  verdict: IdentityVerdict
  nameOk: boolean
  yearOk: boolean
  entityLabel: string
  entityBirthYear: number | null
  reason: string
}
export interface PlayerIdentity {
  knownAs: unknown
  lastName: unknown
  birthYear: unknown
}

const NAME_SUBSTR_MIN = 4 // a contained name shorter than this can't claim a substring match

export function entityMatchesPlayer(entity: RawEntity, player: PlayerIdentity): IdentityCheck {
  const label = entity.labels?.en?.value ?? ''
  const aliasValues = Object.values(entity.aliases ?? {})
    .flat()
    .map((a) => a?.value)
    .filter((v): v is string => typeof v === 'string')
  const candidates = [label, ...aliasValues].map(fold).filter(Boolean)

  const ka = fold(player.knownAs)
  const ln = fold(player.lastName)
  const lnTokens = ln.split(' ').filter(Boolean)
  const contains = (outer: string, inner: string) => inner.length >= NAME_SUBSTR_MIN && outer.includes(inner)
  const nameOk = candidates.some((n) => {
    const tokens = n.split(' ')
    if (ka && (n === ka || tokens.includes(ka) || contains(n, ka) || contains(ka, n))) return true
    if (lnTokens.length && lnTokens.every((t) => tokens.includes(t))) return true
    return false
  })

  const entityBirthYear = parseBirth(entity).year
  const dbYear = player.birthYear == null ? null : Number(player.birthYear)
  const yearOk = entityBirthYear != null && dbYear != null && Number.isFinite(dbYear) && Math.abs(entityBirthYear - dbYear) <= 1

  const parts: string[] = []
  if (!nameOk) parts.push(`entity "${label}" (+${aliasValues.length} aliases) matches neither knownAs nor lastName`)
  if (!yearOk) parts.push(`P569 ${entityBirthYear ?? 'missing'} vs birthYear ${dbYear ?? 'null'} (±1)`)
  const verdict: IdentityVerdict = nameOk && yearOk ? 'ok' : !nameOk && !yearOk ? 'provenance-suspect' : 'identity-weak'
  return { verdict, nameOk, yearOk, entityLabel: label, entityBirthYear, reason: parts.join(' AND ') || 'identity confirmed' }
}

// G53: a person whose first name, last name or knownAs is in none of its item's names (lib/name-qid.ts) is not a
// confirmed identity, whatever the knownAs-and-year gate above says: 5511 passed it with knownAs «Eliáš» on «Zé Elias»
// and the hockey player's first name. Its findings go to the ambiguous queue, never to the fixes.
export function withNameCheck(check: IdentityCheck, names: { verdict: string; why: string } | null | undefined): IdentityCheck {
  if (!names || names.verdict !== 'mismatch' || check.verdict === 'provenance-suspect') return check
  const reason = `name-qid mismatch: ${names.why}`
  return { ...check, verdict: 'identity-weak', reason: check.verdict === 'ok' ? reason : `${check.reason} AND ${reason}` }
}

// routeResult with the identity gate applied. MUST NOT be called for 'provenance-suspect' players
// (they emit zero findings — the orchestrator diverts them to the suspect queue before comparators).
// 'identity-weak' demotes a would-be fix to ambiguous and prefixes existing ambiguous reasons.
export function routeWithIdentity(
  playerId: string,
  knownAs: string,
  r: CompareResult,
  check: IdentityCheck,
): { fix?: FixLine; ambiguous?: AmbiguousLine } {
  if (check.verdict === 'provenance-suspect')
    throw new Error(`routeWithIdentity called for provenance-suspect player ${playerId} — the gate must divert these before comparators`)
  const routed = routeResult(playerId, knownAs, r)
  if (check.verdict === 'ok') return routed
  // identity-weak
  if (routed.fix) {
    const f = routed.fix
    return { ambiguous: { playerId: f.playerId, knownAs: f.knownAs, field: f.field, current: f.current, proposed: f.proposed, evidence: f.evidence, reason: `identity-weak (${check.reason}) — demoted HIGH ${f.field} fix` } }
  }
  if (routed.ambiguous)
    return { ambiguous: { ...routed.ambiguous, reason: `identity-weak (${check.reason}); ${routed.ambiguous.reason}` } }
  return {}
}

// One provenance-suspect.jsonl line — D50 repair input (the QID itself is wrong).
export interface SuspectLine {
  playerId: string
  knownAs: string
  birthYear: unknown
  qid: string
  entityLabel: string
  entityBirthYear: number | null
  reason: string
}

// ── applicator decision helpers (pure — the guarded write path in factcheck-apply.mts is IO only) ──
export const ALLOWED_FACT_FIELDS: FactField[] = ['club', 'birthYear', 'nationality', 'role']

// A Payload relationship (depth ≥ 1) is an object with a `.name`; a plain id/string passes through.
export function relName(rel: unknown): string | undefined {
  if (rel && typeof rel === 'object') return ((rel as any).name as string) ?? undefined
  if (typeof rel === 'string') return rel
  return undefined
}

// Structural gate: is one fixes.jsonl line well-formed and applicable? Returns an error string, or
// null when OK. Rejects unknown fields, missing proposed/evidence, non-int birthYear, and any role
// proposal other than 'P' (the only role change this applicator supports — outfield→goalkeeper).
export function fixShapeError(line: any): string | null {
  if (!line || typeof line !== 'object') return 'not an object'
  if (typeof line.playerId !== 'number' || !Number.isInteger(line.playerId)) return 'playerId not an integer'
  if (!ALLOWED_FACT_FIELDS.includes(line.field)) return `field ${JSON.stringify(line.field)} not in ${ALLOWED_FACT_FIELDS.join('/')}`
  if (line.proposed == null || line.proposed === '') return 'proposed missing'
  if (line.field === 'birthYear' && !Number.isInteger(Number(line.proposed))) return 'birthYear proposed not an integer'
  if (line.field === 'role' && line.proposed !== 'P') return `role proposal ${JSON.stringify(line.proposed)} unsupported (only outfield→P)`
  if (!line.evidence || typeof line.evidence !== 'object' || typeof line.evidence.qid !== 'string') return 'evidence.qid missing'
  return null
}

// Stale-queue protection: does the queue line's `current` still equal the LIVE DB value? birthYear
// numeric, role string, club/nationality by folded relationship name. A mismatch ⇒ the queue was
// built against an older DB ⇒ the line must be refused, never applied blind.
export function currentMatches(field: FactField, lineCurrent: unknown, live: unknown): boolean {
  if (field === 'birthYear') return Number(lineCurrent) === Number(live)
  if (field === 'role') return String(lineCurrent) === String(live)
  return fold(lineCurrent) === fold(relName(live) ?? live)
}

// ── Perplexity Sonar search fallback (D63) ──────────────────────────────────────
// Sonar returns free-text-with-citations, not a Wikidata claim — a different evidence shape
// entirely from the QID-based entityMatchesPlayer gate above, so this is its own comparator,
// not a reuse. Same two-axis spirit though:
//   sourced — the response cites at least one real source; a bare assertion is never HIGH
//   corroborated — at least one OTHER field Sonar reported (not the one being proposed) agrees
//                  with the DB, evidence the search found the same real person and isn't just
//                  confidently describing someone else with a similar name
// Both pass → fix. Either fails → unresolved. Never a silent re-file into the plain ambiguous
// queue — these lines already came from the ambiguous/suspect queue once; a second miss means
// "still can't confirm," reported as such, not quietly re-flagged as merely "ambiguous" again.
export interface SonarPlayerFacts {
  club?: string | null
  birthYear?: number | null
  nationality?: string | null
  role?: 'P' | null // this applicator only ever supports outfield→GK, matching fixShapeError
  sources: string[]
}
export interface SonarGateInput {
  field: FactField
  facts: SonarPlayerFacts
  dbBirthYear: unknown
  dbNationality: unknown
  dbClub: unknown
}
export interface SonarGateResult {
  verdict: 'fix' | 'unresolved'
  reason: string
}
export function sonarGate(input: SonarGateInput): SonarGateResult {
  if (input.facts.sources.length === 0) return { verdict: 'unresolved', reason: 'no citations returned' }

  let corroborated = false
  if (input.field !== 'birthYear' && input.facts.birthYear != null) {
    const dbY = input.dbBirthYear == null ? null : Number(input.dbBirthYear)
    if (dbY != null && Number.isFinite(dbY) && Math.abs(input.facts.birthYear - dbY) <= 1) corroborated = true
  }
  if (!corroborated && input.field !== 'nationality' && input.facts.nationality) {
    if (fold(input.facts.nationality) === fold(input.dbNationality)) corroborated = true
  }
  if (!corroborated && input.field !== 'club' && input.facts.club) {
    if (clubLabelMatches(input.dbClub, input.facts.club)) corroborated = true
  }
  if (!corroborated) return { verdict: 'unresolved', reason: 'no independent corroborating field matched the DB — cannot confirm same person' }
  return { verdict: 'fix', reason: 'sourced + corroborated' }
}

// Build the FixLine for a gated-'fix' Sonar finding. `playerQid` is the player's OWN DB QID
// (traceability only, not re-verified — Sonar wasn't asked to confirm it), 'sonar-search' when
// the player has none.
export function buildSonarFixLine(
  playerId: string,
  knownAs: string,
  field: FactField,
  current: unknown,
  proposed: unknown,
  facts: SonarPlayerFacts,
  playerQid: string | null,
): FixLine {
  return {
    playerId,
    knownAs,
    field,
    current,
    proposed,
    evidence: { qid: playerQid ?? 'sonar-search', qualifiers: { via: 'perplexity/sonar', sources: facts.sources } },
  }
}

// Resolve a proposed value → the Payload update payload, WITHOUT ever creating a club/country. A
// proposed club/country label that maps to no existing row returns `ambiguousReason` (the applicator
// moves that line to the ambiguous queue instead of writing). role→'P' also fixes mainPosition='GK'
// so the row stays role↔position legal.
export interface UpdateResolution {
  data?: Record<string, unknown>
  ambiguousReason?: string
}
export function resolveUpdate(
  field: FactField,
  proposed: unknown,
  maps: { clubs: ClubRow[]; countryByFold: Map<string, number> },
): UpdateResolution {
  if (field === 'birthYear') return { data: { birthYear: Number(proposed) } }
  if (field === 'role') {
    if (proposed !== 'P') return { ambiguousReason: `unsupported role proposal ${JSON.stringify(proposed)}` }
    return { data: { role: 'P', mainPosition: 'GK' } }
  }
  if (field === 'club') {
    const resolved = resolveClubId(proposed, maps.clubs)
    if (resolved.id == null) {
      const detail = resolved.ambiguous
        ? `proposed club "${proposed}" matches multiple existing rows: ${resolved.candidates?.join(', ')}`
        : `proposed club "${proposed}" is not an existing clubs row — not creating`
      return { ambiguousReason: detail }
    }
    return { data: { club: resolved.id } }
  }
  // nationality
  const id = maps.countryByFold.get(fold(proposed))
  if (id == null) return { ambiguousReason: `proposed country "${proposed}" is not an existing countries row` }
  return { data: { nationality: id } }
}
