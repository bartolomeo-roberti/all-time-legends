// Adds a club from its Wikidata item: the name its English Wikipedia page uses (else the item's label), the full name, the
// country (P17) as the format's code, the founding year (P571) and the item and page as sources. The item must be a football
// club and no club of the almanac may hold it. Colours, kits, crest and trophies stay empty for you to fill; the clone name
// is derived by the game when empty.
// The id is the name and the founding year: once the almanac is published it never changes.
// Usage: node scripts/add-club.ts --qid Q123 [--write]
import { args, commit, countries, newId, qidOf, readAlmanac, type Doc } from './lib/almanac.ts'
import { classifyTeam, fold, mainIds, yearFromTime } from './lib/factcheck.ts'
import { enwikiTitle, entities, pageName } from './lib/wikidata.ts'
import { pageUrl } from './lib/wikipedia.ts'

const { flags } = args()
const qid = String(flags.get('qid') ?? '')
if (!/^Q[0-9]+$/.test(qid)) {
  console.error('Usage: node scripts/add-club.ts --qid Q123 [--write]')
  process.exit(2)
}
const almanac = readAlmanac()
const held = [...almanac.clubs].find(([, c]) => qidOf(c) === qid)
if (held) {
  console.error(`${qid} is already the club ${held[0]}.`)
  process.exit(1)
}
const e = (await entities([qid], 'claims|labels|sitelinks', 'clubs')).get(qid)
const named = e && [...almanac.clubs].find(([, c]) => [c.name, c.fullName].some((n) => n && [e.labels?.en?.value, e.sitelinks?.enwiki?.title].some((m) => m && fold(m) === fold(n))))
if (named && !flags.has('write')) console.log(`The club ${named[0]} already has this name and no QID: if it is this club, add ${qid} to its sources instead.`)
if (named && flags.has('write')) {
  console.error(`The club ${named[0]} already has this name: if it is this club, add ${qid} to its sources by hand; if not, give the new club its id by hand.`)
  process.exit(1)
}
if (!e) {
  console.error(`${qid} could not be read from Wikidata.`)
  process.exit(1)
}
if (classifyTeam(e).kind !== 'club') {
  console.error(`${qid} (${e.labels?.en?.value}) is not a football club on Wikidata.`)
  process.exit(1)
}
// The country for sport (P1532), then the country (P17). Where that is the United Kingdom, which the format splits into
// its four nations, the club's place (P131), headquarters (P159) or ground (P115), and the places each lies in (P131), up
// to twelve places read, until one is England, Scotland, Wales or Northern Ireland.
const { codeOf } = countries()
const labelOf = async (q: string) => (await entities([q], 'labels', 'labels')).get(q)?.labels?.en?.value ?? q
const placeNames = await Promise.all([...mainIds(e, 'P1532'), ...mainIds(e, 'P17')].map(labelOf))
let code = placeNames.map((n) => codeOf.get(n.toLowerCase())).find(Boolean)
const queue = ['P131', 'P159', 'P115'].flatMap((p) => mainIds(e, p)), seen = new Set<string>()
while (!code && queue.length && seen.size < 12) {
  const place = queue.shift()!
  if (seen.has(place)) continue
  seen.add(place)
  const item = (await entities([place], 'claims|labels', 'places')).get(place)
  code = codeOf.get(String(item?.labels?.en?.value).toLowerCase())
  if (item) queue.push(...mainIds(item, 'P131'))
}
if (!code) {
  console.error(`The item's country (${placeNames.join(', ') || 'none'}) is not on the format's list: add the club by hand.`)
  process.exit(1)
}
const founded = yearFromTime(e.claims?.P571?.find((c) => c.rank !== 'deprecated')?.mainsnak?.datavalue?.value?.time)
const title = enwikiTitle(e)
const label = e.labels?.en?.value
const name = title ? pageName(title) : label
if (!name) {
  console.error(`${qid} has no English name.`)
  process.exit(1)
}
const club: Doc = {
  name,
  ...(label && label !== name ? { fullName: label } : {}),
  country: code,
  ...(founded ? { founded: String(founded) } : {}),
  sources: [{ type: 'wikidata', reference: qid }, ...(title ? [{ type: 'wikipedia', reference: pageUrl(title) }] : [])],
}
const id = newId(name, founded, (x) => almanac.clubs.has(x))
console.log(`clubs/${id}.json:\n${JSON.stringify(club, null, 2)}`)
if (!flags.has('write')) {
  console.log('Nothing written: rerun with --write to add the club.')
  process.exit(0)
}
process.exit((await commit([{ kind: 'club', id, doc: club }])) ? 0 : 1)
