// Merges the national-team rows a player has twice for the same team, squad and year: the two rows become one with every
// figure either of them has. Where the two disagree the figure is the one in the international table of the player's
// English Wikipedia page, read on 2026-12-27 and listed in FIGURES as [caps, goals].
// Usage: node scripts/national-dupes.ts [--apply]
import { args, commit, readAlmanac, type Change, type Doc } from './lib/almanac.ts'

const FIGURES: Record<string, [number, number]> = {
  'chory-1995 CZE 2026': [5, 1], 'galasek-1973 CZE 1995': [2, 0], 'galasek-1973 CZE 2007': [6, 0], 'galasek-1973 CZE 2008': [9, 0],
  'govedarica-1969 YUG 1995': [6, 0], 'govedarica-1969 YUG 1997': [9, 0], 'hlozek-2002 CZE 2021': [10, 1], 'husbauer-1990 CZE 2017': [4, 0],
  'jankulovski-1977 CZE 2009': [6, 1], 'jarolim-1979 CZE 2008': [9, 0], 'jurasek-2000 CZE 2024': [6, 1], 'kanchelskis-1969 CIS 1992': [6, 0],
  'kezman-1979 YUG 2001': [9, 5], 'kezman-1979 YUG 2002': [10, 3], 'kovacevic-1973 YUG 1995': [6, 3], 'mihajlovic-1969 YUG 1997': [10, 2],
  'mijatovic-1969 YUG 1997': [8, 11], 'mijatovic-1969 YUG 2000': [12, 4], 'milosevic-1973 YUG 1995': [7, 4], 'milosevic-1973 YUG 1997': [9, 5],
  'pudil-1985 CZE 2008': [0, 0], 'rozehnal-1980 CZE 2008': [11, 0], 'sasa-ilic-1977 YUG 2001': [2, 0], 'savicevic-1966 YUG 1997': [10, 3],
  'savicevic-1966 YUG 1999': [4, 0], 'stojkovic-1965 YUG 1995': [3, 0], 'sural-1990 CZE 2016': [8, 0], 'visinsky-2003 CZE 2026': [3, 1],
}
const keyOf = (r: Doc) => [r.team ?? '', r.teamName ?? '', r.squad ?? '', r.from, r.to].join('|')
const changes: Change[] = []
let merged = 0
for (const [id, doc] of readAlmanac().people) {
  const kept = new Map<string, Doc>()
  for (const row of doc.player?.nationalTeam ?? []) {
    const first = kept.get(keyOf(row))
    if (!first) { kept.set(keyOf(row), { ...row }); continue }
    merged++
    const figures = FIGURES[`${id} ${row.team} ${row.from}`]
    if (figures) { [first.caps, first.goals] = figures; continue }
    for (const k of ['caps', 'goals', 'conceded']) {
      if (first[k] !== undefined && row[k] !== undefined && first[k] !== row[k]) throw new Error(`${id} ${keyOf(row)}: ${k} ${first[k]} and ${row[k]}`)
      first[k] ??= row[k]
      if (first[k] === undefined) delete first[k]
    }
  }
  if (kept.size < (doc.player?.nationalTeam ?? []).length) {
    const next = structuredClone(doc)
    next.player.nationalTeam = [...kept.values()]
    changes.push({ kind: 'person', id, doc: next })
  }
}
console.log(`${merged} rows merged, ${changes.length} players`)
if (args().flags.has('apply')) process.exit((await commit(changes)) ? 0 : 1)
