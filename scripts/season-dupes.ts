// Merges the league rows a player has twice for one season, once under a calendar year ("2014") and once under a split
// season ("2013/14" or "2014/15"): same club, same appearances (5 or more) and same goals. The label kept is the one the
// other rows of that club use within two years, or the split one when they do not tell.
// Usage: node scripts/season-dupes.ts [--apply]
import { args, commit, readAlmanac, type Change, type Doc } from './lib/almanac.ts'
import { sameSeasonTwice } from './lib/seasondupes.ts'

const { people, clubs } = readAlmanac()
const nameOf = (r: Doc): string => clubs.get(r.club)?.name ?? r.clubName ?? ''
const split = (r: Doc) => r.season.includes('/')
const labels = new Map<string, { split: number; year: number }>()
for (const doc of people.values()) for (const r of doc.player?.career ?? []) {
  const k = `${nameOf(r)}|${r.season.slice(0, 4)}`
  const v = labels.get(k) ?? { split: 0, year: 0 }
  v[split(r) ? 'split' : 'year']++
  labels.set(k, v)
}
const changes: Change[] = []
for (const [id, doc] of people) {
  const career: Doc[] = doc.player?.career ?? []
  const pairs = sameSeasonTwice(career, nameOf)
  if (!pairs.length) continue
  const next = structuredClone(doc)
  const drop = new Set<number>()
  for (const [y, s] of pairs) {
    const votes = { split: 0, year: 0 }
    for (const name of new Set([nameOf(career[y]), nameOf(career[s])])) for (let d = -2; d <= 2; d++) {
      const v = labels.get(`${name}|${Number(career[y].season) + d}`)
      if (v) { votes.split += v.split; votes.year += v.year }
    }
    const [kept, gone] = votes.year > votes.split ? [y, s] : [s, y]
    if (!career[kept].club && career[gone].club) { delete next.player.career[kept].clubName; next.player.career[kept] = { season: career[kept].season, club: career[gone].club, ...next.player.career[kept] } }
    drop.add(gone)
    console.log(`${id}: ${career[kept].season} kept, ${career[gone].season} removed, ${nameOf(career[kept])} ${career[kept].apps}/${career[kept].goals}`)
  }
  next.player.career = next.player.career.filter((_: Doc, i: number) => !drop.has(i))
  changes.push({ kind: 'person', id, doc: next })
}
console.log(`${changes.length} players`)
if (args().flags.has('apply')) process.exit((await commit(changes)) ? 0 : 1)
