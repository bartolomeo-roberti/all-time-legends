// Checks each player against his Wikidata item: the club at his prime year (P54) against `mainClub`, the birth year (P569),
// the nationality (national teams, then P27) and the role (P413). It first checks that the item is the person: its label or
// an alias carries his name and its birth year is within a year of his. Writes nothing to the almanac:
//   scripts/out/factcheck-fixes.jsonl       findings a rule holds as certain, for apply-fixes.ts
//   scripts/out/factcheck-ambiguous.jsonl   findings that need a person to look, or factcheck-sonar.ts
//   scripts/out/provenance-suspect.jsonl    people whose QID names someone else: fix the QID, not the fields
// Usage: node scripts/factcheck-wikidata.ts [--ids id,id] [--limit N]
import path from 'node:path'
import { OUT, ROLE_LETTER, args, countries, qidOf, readAlmanac, writeJsonl, type Doc } from './lib/almanac.ts'
import {
  POSITION_QID_GROUP, classifyTeam, compareBirthYear, compareNationality, comparePositionGroup, comparePrimeClub,
  entityMatchesPlayer, fold, parsePlayerClaims, positionGroupFromLabel, routeWithIdentity,
  type AmbiguousLine, type FixLine, type PosGroup, type TeamInfo,
} from './lib/factcheck.ts'
import { entities } from './lib/wikidata.ts'

const { flags } = args()
const almanac = readAlmanac()
const { nameOf } = countries()
const countryByFold = new Map([...nameOf.values()].map((n) => [fold(n), n]))

const wanted = typeof flags.get('ids') === 'string' ? new Set(String(flags.get('ids')).split(',')) : null
let people = [...almanac.people].filter(([id, d]) => d.player && qidOf(d) && (!wanted || wanted.has(id)))
const limit = Number(flags.get('limit')) || 0
if (limit) people = people.slice(0, limit)
console.log(`Checking ${people.length} players against Wikidata.`)

const playerEnts = await entities(people.map(([, d]) => qidOf(d)!), 'claims|labels|aliases', 'people')
const claimsOf = new Map(people.flatMap(([id, d]) => {
  const e = playerEnts.get(qidOf(d)!)
  return e ? [[id, parsePlayerClaims(qidOf(d)!, e)] as const] : []
}))

// The teams of every P54 claim, then the labels of their countries, the positions and the citizenships.
const teamQids = new Set([...claimsOf.values()].flatMap((c) => c.p54.map((e) => e.teamQid)))
const teamEnts = await entities([...teamQids], 'claims|labels', 'teams')
const teams = new Map<string, TeamInfo>()
for (const q of teamQids) {
  const e = teamEnts.get(q)
  if (!e) { teams.set(q, { qid: q, kind: 'other', label: q }); continue }
  const c = classifyTeam(e)
  teams.set(q, { qid: q, kind: c.kind, label: c.label, countryQid: c.countryQid })
}
const posQids = new Set([...claimsOf.values()].flatMap((c) => c.positionQids.filter((q) => !(q in POSITION_QID_GROUP))))
const citizenQids = new Set([...claimsOf.values()].flatMap((c) => c.citizenshipQids))
const countryQids = new Set([...teams.values()].flatMap((t) => (t.countryQid ? [t.countryQid] : [])))
const labelEnts = await entities([...countryQids, ...posQids, ...citizenQids], 'labels', 'labels')
const labelOf = (q: string) => labelEnts.get(q)?.labels?.en?.value ?? ''
for (const t of teams.values()) if (t.kind === 'national' && t.countryQid) t.countryName = countryByFold.get(fold(labelOf(t.countryQid)))
const positionGroups = new Map<string, PosGroup | null>(Object.entries(POSITION_QID_GROUP))
for (const q of posQids) positionGroups.set(q, positionGroupFromLabel(labelOf(q)))
const citizenship = (q: string) => countryByFold.get(fold(labelOf(q)))

const fixes: FixLine[] = [], ambiguous: AmbiguousLine[] = [], suspects: Doc[] = []
for (const [id, d] of people) {
  const claims = claimsOf.get(id)
  if (!claims) continue
  const born = Number(String(d.born).slice(0, 4))
  const check = entityMatchesPlayer(playerEnts.get(claims.qid)!, { knownAs: d.name.known, lastName: d.name.family, birthYear: born })
  if (check.verdict === 'provenance-suspect') {
    suspects.push({ playerId: id, knownAs: d.name.known, birthYear: born, qid: claims.qid, entityLabel: check.entityLabel, entityBirthYear: check.entityBirthYear, reason: check.reason })
    continue
  }
  const club = almanac.clubs.get(d.player.mainClub)?.name ?? null
  for (const r of [
    comparePrimeClub(claims, d.player.primeYear, club, teams),
    compareBirthYear(claims, born),
    compareNationality(claims, nameOf.get(d.nationality) ?? null, teams, citizenship),
    comparePositionGroup(claims, ROLE_LETTER[d.player.role], positionGroups),
  ]) {
    const routed = routeWithIdentity(id, d.name.known, r, check)
    if (routed.fix) fixes.push(routed.fix)
    if (routed.ambiguous) ambiguous.push(routed.ambiguous)
  }
}

writeJsonl(path.join(OUT, 'factcheck-fixes.jsonl'), fixes)
writeJsonl(path.join(OUT, 'factcheck-ambiguous.jsonl'), ambiguous)
writeJsonl(path.join(OUT, 'provenance-suspect.jsonl'), suspects)
const byField = (rows: { field: string }[]) => Object.entries(Object.groupBy(rows, (r) => r.field)).map(([f, r]) => `${f} ${r!.length}`).join(', ') || 'none'
console.log(`Fixes: ${fixes.length} (${byField(fixes)}). Ambiguous: ${ambiguous.length} (${byField(ambiguous)}). Wrong QID: ${suspects.length}.`)
console.log('Queues in scripts/out/. Apply the fixes with: node scripts/apply-fixes.ts scripts/out/factcheck-fixes.jsonl --apply')
