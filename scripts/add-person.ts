// Adds a player from his Wikidata item. The item must be a footballer's (P106) with a birth year, and no person of the
// almanac may hold it. From the item: the known name his English Wikipedia page uses (else the label), the given and family
// names (P735, P734), the birth year, the nationality (his national teams, else P27) as the format's code, the role from
// his positions (P413), the height (P2048) and the item and page as sources. From the model, on the calibration of
// rate-player.ts: the 60 sub-attributes, the stature, the prime year, the main position and the foot. The main club is the
// club of the almanac his Wikidata spells (P54) place him at in his prime year, or --club; add a missing club first with
// add-club.ts. Prose, career, honours and look stay empty: write-prose.ts writes the prose.
// Needs OPENROUTER_API_KEY (your own key); LLM_MODEL, deepseek/deepseek-chat by default.
// Usage: node scripts/add-person.ts --qid Q123 [--club club-id] [--role goalkeeper|defender|midfielder|forward] [--write]
import { args, commit, countries, newId, qidOf, readAlmanac, type Doc } from './lib/almanac.ts'
import { POSITION_QID_GROUP, classifyTeam, fold, mainIds, parsePlayerClaims, positionGroupFromLabel } from './lib/factcheck.ts'
import { askArray, requireKey } from './lib/openrouter.ts'
import { POSITIONS, PRIME_AGE_MIN, checkAnswer, ratingPrompt, ratingsOf } from './lib/rating.ts'
import { enwikiTitle, entities, pageName } from './lib/wikidata.ts'
import { pageUrl } from './lib/wikipedia.ts'

const FOOTBALLER = 'Q937857'
const ROLE_OF_GROUP: Record<string, string> = { GK: 'goalkeeper', DEF: 'defender', MID: 'midfielder', FWD: 'forward' }
const stop = (message: string): never => {
  console.error(message)
  process.exit(1)
}

const { flags } = args()
const qid = String(flags.get('qid') ?? '')
if (!/^Q[0-9]+$/.test(qid)) {
  console.error('Usage: node scripts/add-person.ts --qid Q123 [--club club-id] [--role goalkeeper|defender|midfielder|forward] [--write]')
  process.exit(2)
}
requireKey()
const almanac = readAlmanac()
const { codeOf } = countries()
const holder = [...almanac.people].find(([, d]) => qidOf(d) === qid)
if (holder) stop(`${qid} is already the person ${holder[0]}.`)

const e = (await entities([qid], 'claims|labels|aliases|sitelinks', 'people')).get(qid) ?? stop(`${qid} could not be read from Wikidata.`)
if (!mainIds(e, 'P106').includes(FOOTBALLER)) stop(`${qid} (${e.labels?.en?.value}) is not a footballer on Wikidata (P106).`)
const claims = parsePlayerClaims(qid, e)
const born = claims.birthYear ?? stop(`${qid} has no birth date on Wikidata.`)
const title = enwikiTitle(e)
const label = e.labels?.en?.value
const known = (title ? pageName(title) : label) ?? stop(`${qid} has no English name.`)

// The labels of his given and family names, positions, citizenships, national teams' countries and clubs.
const teamEnts = await entities(claims.p54.map((s) => s.teamQid), 'claims|labels', 'teams')
const teams = [...teamEnts].map(([q, t]) => ({ q, ...classifyTeam(t) }))
const given = mainIds(e, 'P735')[0], family = mainIds(e, 'P734')[0]
const labels = await entities([given, family, ...claims.positionQids, ...claims.citizenshipQids, ...teams.flatMap((t) => (t.countryQid ? [t.countryQid] : []))].filter(Boolean), 'labels', 'labels')
const labelOf = (q?: string) => (q ? labels.get(q)?.labels?.en?.value : undefined)

const nationalCodes = teams.filter((t) => t.kind === 'national').map((t) => codeOf.get(String(labelOf(t.countryQid)).toLowerCase())).filter(Boolean)
const nationality = nationalCodes[0] ?? claims.citizenshipQids.map((q) => codeOf.get(String(labelOf(q)).toLowerCase())).find(Boolean)
  ?? stop(`No national team or citizenship of ${known} is a country of the format's list: add him by hand.`)

const groups = claims.positionQids.map((q) => POSITION_QID_GROUP[q] ?? positionGroupFromLabel(labelOf(q) ?? '')).filter(Boolean) as string[]
const counted = Object.entries(Object.groupBy(groups, (g) => g)).sort((a, b) => b[1]!.length - a[1]!.length)
const role = String(flags.get('role') ?? ROLE_OF_GROUP[counted[0]?.[0] ?? ''] ?? stop(`${known} has no position on Wikidata: pass --role.`))
if (!Object.values(ROLE_OF_GROUP).includes(role)) stop(`--role is goalkeeper, defender, midfielder or forward.`)
const keeper = role === 'goalkeeper'

const heightClaim = e.claims?.P2048?.find((c) => c.rank !== 'deprecated')?.mainsnak?.datavalue?.value
const height = heightClaim ? Math.round(Number(heightClaim.amount) * (String(heightClaim.unit).endsWith('Q11573') ? 100 : 1)) : undefined

const clubsAt = teams.filter((t) => t.kind === 'club').map((t) => t.label).slice(0, 8).join(', ')
const answer = (await askArray(ratingPrompt([{ knownAs: known, born, position: role, context: `${labelOf(claims.citizenshipQids[0]) ?? nationality}; clubs: ${clubsAt}` }]), { temperature: 0.3, maxTokens: 6000 }))?.[0] as Doc | undefined
if (!answer) stop('The model gave no answer.')
const why = checkAnswer(answer!, keeper)
const currentYear = new Date().getFullYear()
const prime = Number(answer!.primeYear)
if (!(prime >= born + PRIME_AGE_MIN && prime <= Math.min(currentYear, born + 50))) why.push(`prime year ${answer!.primeYear} is not a season he could have played`)
const mainPosition = keeper ? 'GK' : String(answer!.mainPosition)
if (!keeper && (!POSITIONS.includes(mainPosition) || mainPosition === 'GK')) why.push(`main position ${answer!.mainPosition} is not an outfield position`)
if (!['right', 'left', 'both'].includes(answer!.foot)) why.push(`foot ${answer!.foot} is not right, left or both`)
if (why.length) stop(`The model's answer is refused: ${why.join('; ')}. Run again, or add him by hand.`)

let mainClub = typeof flags.get('club') === 'string' ? String(flags.get('club')) : undefined
if (mainClub && !almanac.clubs.has(mainClub)) stop(`No club of the almanac has the id ${mainClub}.`)
if (!mainClub) {
  const atPrime = claims.p54.filter((s) => (s.startYear ?? -Infinity) <= prime && prime <= (s.endYear ?? Infinity) && teams.find((t) => t.q === s.teamQid)?.kind === 'club')
  const held = atPrime.map((s) => [...almanac.clubs].find(([, c]) => qidOf(c) === s.teamQid)?.[0]).filter(Boolean) as string[]
  mainClub = held[0] ?? stop(`None of his clubs in ${prime} is in the almanac (${atPrime.map((s) => `${teams.find((t) => t.q === s.teamQid)?.label} ${s.teamQid}`).join(', ') || 'no spell covers that year'}): add it with add-club.ts --qid, or pass --club.`)
}

const id = newId(known, born, (x) => almanac.people.has(x))
const r = ratingsOf(answer!, keeper, id)
const name: Doc = { known }
if (labelOf(given)) name.given = labelOf(given)
if (labelOf(family)) name.family = labelOf(family)
if (label && fold(label) !== fold(known)) name.full = label
const person: Doc = {
  name, born: String(born), nationality,
  ...(height && height >= 140 && height <= 215 ? { appearance: { height } } : {}),
  player: { role, mainPosition, foot: answer!.foot, stature: r.stature, primeYear: prime, mainClub, attributes: r.attributes },
  sources: [{ type: 'wikidata', reference: qid }, ...(title ? [{ type: 'wikipedia', reference: pageUrl(title) }] : [])],
}
console.log(`people/${id}.json: ${known}, born ${born}, ${nationality}, ${role} ${mainPosition}, stature ${answer!.statureScore}★, prime ${prime} at ${mainClub}${height ? `, ${height} cm` : ''}`)
if (!flags.has('write')) {
  console.log('Nothing written: rerun with --write to add him. The model is asked again on each run.')
  process.exit(0)
}
process.exit((await commit([{ kind: 'person', id, doc: person }])) ? 0 : 1)
