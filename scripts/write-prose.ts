// Writes a player's prose with a model: `playingStyle` (how he played) or `careerSummary` (the arc of his career), one
// sentence of at most 280 characters, anchored to his prime year and, when he has an English Wikipedia page, to its lead.
// Every proposal goes to scripts/out/prose-<field>.jsonl to be read. --write fills only an empty field; --overwrite, with
// --ids, also replaces the text a field holds. A model's prose can be wrong: read it before you publish it.
// Needs OPENROUTER_API_KEY (your own key); LLM_MODEL, deepseek/deepseek-chat by default.
// Usage: node scripts/write-prose.ts --field playingStyle|careerSummary [--ids id,id] [--limit N] [--write] [--overwrite]
import path from 'node:path'
import { OUT, appendJsonl, args, commit, countries, readAlmanac, sleep, type Change, type Doc } from './lib/almanac.ts'
import { askObject, requireKey } from './lib/openrouter.ts'
import { lead, titleOfSources } from './lib/wikipedia.ts'

requireKey()
const { flags } = args()
const field = String(flags.get('field') ?? '')
if (!['playingStyle', 'careerSummary'].includes(field)) {
  console.error('Usage: node scripts/write-prose.ts --field playingStyle|careerSummary [--ids id,id] [--limit N] [--write] [--overwrite]')
  process.exit(2)
}
const almanac = readAlmanac()
const { nameOf } = countries()
const ids = typeof flags.get('ids') === 'string' ? new Set(String(flags.get('ids')).split(',')) : null
const overwrite = flags.has('overwrite') && ids !== null
let people = [...almanac.people].filter(([id, d]) => d.player && (ids ? ids.has(id) : !d.player[field]))
if (Number(flags.get('limit'))) people = people.slice(0, Number(flags.get('limit')))
console.log(`${people.length} players to write ${field} for.`)

const ASK = field === 'playingStyle'
  ? 'Write a 1-sentence playingStyle for each player. Format: "Role known for X; Y." Reference position + the ERA OF THEIR PRIME (prime below), never their birth decade. Be specific, factual.'
  : 'Write a 1-sentence career arc for each player (emergence → peak clubs/years → legacy), in flowing prose with no arrows. Anchor any era language to their PRIME (prime below), never their birth decade. Be factual, use club names. NEVER write a placeholder such as "Club X": if you do not know a club, name only the ones you know.'
const BATCH = 5
const changes: Change[] = []
let proposed = 0
for (let i = 0; i < people.length; i += BATCH) {
  const batch = people.slice(i, i + BATCH)
  let prompt = `${ASK} At most 280 characters, present tense where it describes how he played. Use the Wikipedia lead when one is given and add nothing it contradicts.\n\n`
  for (const [id, d] of batch) {
    const title = titleOfSources(d)
    const text = title ? await lead(title) : null
    prompt += `Player ${id}: ${d.name.known} (born ${String(d.born).slice(0, 4)}, prime ${d.player.primeYear}, ${d.player.mainPosition}, ${nameOf.get(d.nationality) ?? d.nationality}, best known at ${almanac.clubs.get(d.player.mainClub)?.name ?? d.player.mainClub})\n`
    if (text) prompt += `Wikipedia lead: ${text.slice(0, 1200)}\n`
    prompt += '\n'
  }
  prompt += 'Return JSON: {"texts":[{"id":"the player id above","text":"..."}]}. No markdown.'
  const answer = await askObject(prompt, { temperature: 0.5 })
  for (const t of (answer?.texts as Doc[] | undefined) ?? []) {
    const d = batch.find(([id]) => id === t.id)?.[1]
    const text = String(t.text ?? '').trim()
    if (!d || !text || text.length > 280) { console.error(`  skipped ${t.id}: ${!d ? 'not in this batch' : 'empty or over 280 characters'}`); continue }
    appendJsonl(path.join(OUT, `prose-${field}.jsonl`), { id: t.id, field, before: d.player[field] ?? null, text })
    console.log(`  ${t.id}: ${text}`)
    proposed++
    if (d.player[field] && !overwrite) continue
    const doc = structuredClone(d)
    doc.player[field] = text
    changes.push({ kind: 'person', id: t.id, doc })
  }
  await sleep(1500)
}

if (!flags.has('write')) {
  console.log(`${proposed} texts proposed, ${changes.length} of them for an empty field${overwrite ? ' or to overwrite' : ''}; nothing written: rerun with --write to write them.`)
  process.exit(0)
}
process.exit((await commit(changes)) ? 0 : 1)
