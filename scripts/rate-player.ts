// Rates players again with a model: the 60 sub-attributes and the stature, at the player's prime, on the calibration of
// lib/anchors.ts. A keeper's ten goalkeeping attributes are set on the level his stature supports; an outfielder's come
// from the seeded draw of lib/evidence-rating.ts, keyed by his id.
// The categories are left out, so the format reads each as the mean of its ten. An answer that fails a check (an attribute
// missing or off the scale, a keeper's technical attribute over 3 stars, a flat category) is not written and goes to
// scripts/out/rate-rejects.jsonl. The model's prime year is printed beside the file's and never written: the prime is
// a season of the career, which the model does not see.
// Needs OPENROUTER_API_KEY (your own key); LLM_MODEL, deepseek/deepseek-chat by default.
// Usage: node scripts/rate-player.ts --ids id,id [--write]   (without --write it prints the change and writes nothing)
import path from 'node:path'
import { OUT, appendJsonl, args, commit, countries, readAlmanac, sleep, starsOf, type Change, type Doc } from './lib/almanac.ts'
import { fold } from './lib/factcheck.ts'
import { askArray, requireKey } from './lib/openrouter.ts'
import { checkAnswer, ratingPrompt, ratingsOf } from './lib/rating.ts'

requireKey()
const { flags } = args()
const ids = typeof flags.get('ids') === 'string' ? String(flags.get('ids')).split(',') : []
if (!ids.length) {
  console.error('Usage: node scripts/rate-player.ts --ids id,id [--write]')
  process.exit(2)
}
const almanac = readAlmanac()
const { nameOf } = countries()
const BATCH = Number(process.env.BATCH) || 5
const players = ids.map((id) => [id, almanac.people.get(id)] as const).filter(([id, d]) => {
  if (!d?.player) console.error(`  ${id}: no player of that id`)
  return d?.player
}) as [string, Doc][]

const mean = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0) / 10
const changes: Change[] = []
for (let i = 0; i < players.length; i += BATCH) {
  const batch = players.slice(i, i + BATCH)
  const answer = await askArray(ratingPrompt(batch.map(([, d]) => ({
    knownAs: d.name.known, born: Number(String(d.born).slice(0, 4)), position: d.player.mainPosition,
    context: `${d.player.role}, ${nameOf.get(d.nationality) ?? d.nationality}, prime ${d.player.primeYear} at ${almanac.clubs.get(d.player.mainClub)?.name ?? d.player.mainClub}`,
  }))), { temperature: 0.3, maxTokens: 12000 })
  if (!answer) { console.error(`  batch ${i / BATCH + 1}: no answer`); continue }
  for (const [id, d] of batch) {
    const a = answer.find((x) => x && typeof x === 'object' && fold((x as Doc).knownAs) === fold(d.name.known)) as Doc | undefined
    const keeper = d.player.role === 'goalkeeper'
    const why = a ? checkAnswer(a, keeper) : ['no answer for this player']
    if (why.length) {
      appendJsonl(path.join(OUT, 'rate-rejects.jsonl'), { id, knownAs: d.name.known, why })
      console.error(`  REJECTED ${id}: ${why.join('; ')}`)
      continue
    }
    const r = ratingsOf(a!, keeper, id)
    const line = Object.keys(r.attributes).map((c) => `${c} ${(mean(d.player.attributes[c]) | 0)}→${mean(r.attributes[c]) | 0}`).join(', ')
    console.log(`${id}: stature ${starsOf(d.player.stature)}★ → ${starsOf(r.stature)}★; ${line}${a!.primeYear !== d.player.primeYear ? `; the model's prime ${a!.primeYear}, the file's ${d.player.primeYear} (not written)` : ''}`)
    appendJsonl(path.join(OUT, 'ratings.jsonl'), { id, at: new Date().toISOString(), stature: r.stature, attributes: r.attributes })
    const doc = structuredClone(d)
    doc.player.stature = r.stature
    doc.player.attributes = r.attributes
    delete doc.player.categories
    changes.push({ kind: 'person', id, doc })
  }
  await sleep(1500)
}

if (!flags.has('write')) {
  console.log(`${changes.length} players rated; nothing written: rerun with --write to write.`)
  process.exit(0)
}
process.exit((await commit(changes)) ? 0 : 1)
