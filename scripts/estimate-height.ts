// Estimates the height of each player the almanac holds none for, with a model judging from position, era, nationality and
// build, and marks it as an estimate in extensions.footballReborn.heightEstimated. Every answer goes to
// scripts/out/heights.jsonl. A height from a source (Wikidata P2048, a club's page) beats an estimate: write that one by hand.
// Needs OPENROUTER_API_KEY (your own key); LLM_MODEL, deepseek/deepseek-chat by default.
// Usage: node scripts/estimate-height.ts [--ids id,id] [--write]
import path from 'node:path'
import { OUT, appendJsonl, args, commit, countries, readAlmanac, sleep, type Change, type Doc } from './lib/almanac.ts'
import { askObject, requireKey } from './lib/openrouter.ts'

requireKey()
const { flags } = args()
const almanac = readAlmanac()
const { nameOf } = countries()
const ids = typeof flags.get('ids') === 'string' ? new Set(String(flags.get('ids')).split(',')) : null
const people = [...almanac.people].filter(([id, d]) => d.player && !d.appearance?.height && (!ids || ids.has(id)))
console.log(`${people.length} players with no height.`)

const BATCH = 20
const changes: Change[] = []
for (let i = 0; i < people.length; i += BATCH) {
  const batch = people.slice(i, i + BATCH)
  const lines = batch.map(([id, d]) => `${id}: ${d.name.known}, born ${String(d.born).slice(0, 4)}, ${d.player.mainPosition}, ${nameOf.get(d.nationality) ?? d.nationality}, prime ${d.player.primeYear}`).join('\n')
  const answer = await askObject(`No recorded height exists for these footballers. Give your best ESTIMATE in centimetres for each, judging from position, era, nationality and build — a 1930s Italian goalkeeper and a 1960s Dutch centre-forward do not share an average.

${lines}

Rules:
- Whole numbers between 155 and 205.
- This is an estimate, not a claim of measurement. Estimate every one; do not omit anybody.

Return ONLY JSON: {"players":[{"id":"the id above","heightCm":NNN}]}.`)
  for (const p of (answer?.players as Doc[] | undefined) ?? []) {
    const d = batch.find(([id]) => id === p.id)?.[1]
    const cm = Number(p.heightCm)
    if (!d || !Number.isInteger(cm) || cm < 155 || cm > 205) { console.error(`  skipped ${p.id}: ${JSON.stringify(p.heightCm)}`); continue }
    appendJsonl(path.join(OUT, 'heights.jsonl'), { id: p.id, heightCm: cm })
    console.log(`  ${p.id}: ${cm} cm`)
    const doc = structuredClone(d)
    doc.appearance = { ...doc.appearance, height: cm }
    doc.extensions = { ...doc.extensions, footballReborn: { ...doc.extensions?.footballReborn, heightEstimated: true } }
    changes.push({ kind: 'person', id: p.id, doc })
  }
  await sleep(1500)
}

if (!flags.has('write')) {
  console.log(`${changes.length} heights estimated; nothing written: rerun with --write to write.`)
  process.exit(0)
}
process.exit((await commit(changes)) ? 0 : 1)
