// Adds a coach from his Wikidata item: name, birth year, nationality (citizenship, as the format's code), his spells as
// coach (P6087, with the start and end years Wikidata gives; a team of the almanac by its QID, else its label as teamName)
// and the item and page as sources. The stature is given (--stature, on the rating grid); formations and characteristics
// come from the passes of coach-forms.ts and the evidence scripts.
// Usage: node scripts/add-coach.ts --qid Q123 --stature 99 [--write]
import { args, commit, countries, newId, qidOf, readAlmanac, MIDPOINTS as STATURES, type Doc } from './lib/almanac.ts'
import { mainIds, yearFromTime } from './lib/factcheck.ts'
import { enwikiTitle, entities, pageName } from './lib/wikidata.ts'
import { pageUrl } from './lib/wikipedia.ts'

const stop = (m: string): never => { console.error(m); process.exit(1) }
const { flags } = args()
const qid = String(flags.get('qid') ?? ''); const stature = Number(flags.get('stature'))
if (!/^Q[0-9]+$/.test(qid) || !STATURES.includes(stature)) stop('Usage: node scripts/add-coach.ts --qid Q123 --stature <one of the grid> [--write]')
const almanac = readAlmanac(); const { codeOf } = countries()
const holder = [...almanac.people].find(([, d]) => qidOf(d) === qid)
if (holder) stop(`${qid} is already the person ${holder[0]}.`)
const e = (await entities([qid], 'claims|labels|sitelinks', 'people')).get(qid) ?? stop(`${qid} could not be read.`)
const title = enwikiTitle(e); const label = e.labels?.en?.value
const known = (title ? pageName(title) : label) ?? stop('No English name.')
const born = yearFromTime(e.claims?.P569?.[0]?.mainsnak?.datavalue?.value?.time) ?? stop('No birth year.')
const claims = (e.claims?.P6087 ?? []).filter((c) => c.rank !== 'deprecated')
const teamQids = claims.map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean) as string[]
const labels = await entities([...teamQids, ...mainIds(e, 'P27')], 'labels', 'labels')
const labelOf = (q: string) => labels.get(q)?.labels?.en?.value ?? q
const nationality = mainIds(e, 'P27').map((q) => codeOf.get(labelOf(q).toLowerCase())).find(Boolean) ?? stop('Citizenship is not a country of the format.')
const spells = claims.map((c) => {
  const q = c.mainsnak?.datavalue?.value?.id as string
  const from = yearFromTime(c.qualifiers?.P580?.[0]?.datavalue?.value?.time), to = yearFromTime(c.qualifiers?.P582?.[0]?.datavalue?.value?.time)
  const club = [...almanac.clubs].find(([, d]) => qidOf(d) === q)?.[0]
  const national = codeOf.get(labelOf(q).replace(/ men's national football team$/, '').toLowerCase())
  return { ...(club ? { team: club } : national && / national football team$/.test(labelOf(q)) ? { team: national } : { teamName: labelOf(q) }), ...(from ? { from } : {}), ...(to ? { to } : {}) }
}).sort((a, b) => (a.from ?? 0) - (b.from ?? 0))
const id = newId(known, born, (x) => almanac.people.has(x))
const person: Doc = {
  name: { known }, born: String(born), nationality,
  coach: { stature, spells },
  sources: [{ type: 'wikidata', reference: qid }, ...(title ? [{ type: 'wikipedia', reference: pageUrl(title) }] : [])],
}
console.log(`people/${id}.json: ${known}, born ${born}, ${nationality}, stature ${stature}, ${spells.length} spells`)
for (const s of spells) console.log(`  ${(s as Doc).team ?? (s as Doc).teamName} ${s.from ?? '?'}-${s.to ?? '?'}`)
if (!flags.has('write')) { console.log('Nothing written: rerun with --write.'); process.exit(0) }
process.exit((await commit([{ kind: 'person', id, doc: person }])) ? 0 : 1)
