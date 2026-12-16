// One-off attribute corrections for goalkeepers famous for their feet or their shooting (M-GK-1). Values are on the 14-level grid.
// Usage: node scripts/gk-fixes.ts [--apply]
import { args, commit, readAlmanac, type Change } from './lib/almanac.ts'

const FIXES: Record<string, Record<string, number>> = {
  'ceni-1973': { longShots: 99, finishing: 80 },
  'chilavert-1965': { longShots: 99, finishing: 80 },
  'ederson-1993': { longPassing: 118, shortPassing: 118, ballControl: 99 },
  'bravo-1983': { shortPassing: 80, longPassing: 99 },
  'oblak-1993': { shortPassing: 61, longPassing: 80, ballControl: 61 },
  'ricardo-1976': { longShots: 23, shortPassing: 61, longPassing: 80, ballControl: 42 },
  'neuer-1986': { longPassing: 118, shortPassing: 118 },
  'ter-stegen-1992': { longPassing: 118, shortPassing: 118 },
  'higuita-1966': { shortPassing: 80, longShots: 61, dribbling: 99 },
  'butt-1974': { longShots: 80, finishing: 99 },
  'amadeo-carrizo-1926': { shortPassing: 61 },
  'vanja-milinkovic-savic-1997': { longShots: 42, longPassing: 118, shortPassing: 80, ballControl: 61, distribution: 194 },
  'jorge-campos-1966': { finishing: 80, longShots: 61, dribbling: 118, shortPassing: 61, ballControl: 99, distribution: 194 },
  'itandje-1982': { longShots: 23 },
  'marchetti-1983': { longShots: 23 },
  'sifakis-1984': { longShots: 23 },
  'gulacsi-1990': { longShots: 23 },
  'gabulov-1983': { longShots: 23 },
  'raul-rangel-2000': { longShots: 23 },
}
const GRID = [7, 23, 42, 61, 80, 99, 118, 137, 156, 175, 194, 213, 232, 250]
const { flags } = args()
const almanac = readAlmanac()
const changes: Change[] = []
for (const [id, fix] of Object.entries(FIXES)) {
  const p = almanac.people.get(id)
  if (!p?.player) { console.error(`missing: ${id}`); continue }
  for (const [attr, v] of Object.entries(fix)) {
    if (!GRID.includes(v)) throw new Error(`${id} ${attr}=${v} is off the grid`)
    const group = ['technical', 'goalkeeping'].find((g) => attr in p.player.attributes[g])
    if (!group) { console.error(`${id}: no ${attr}`); continue }
    console.log(`${id} ${attr} ${p.player.attributes[group][attr]} -> ${v}`)
    p.player.attributes[group][attr] = v
  }
  changes.push({ kind: 'person', id, doc: p })
}
if (flags.has('apply')) await commit(changes)
