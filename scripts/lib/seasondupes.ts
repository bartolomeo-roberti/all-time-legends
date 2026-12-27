// Finds the league rows a career has twice for one season under two labels, "2014" and "2013/14" or "2014/15". No IO.
import type { Doc } from './almanac.ts'
import { clubKey } from './current.ts'

/** Index pairs [calendar-year row, split-season row]: same club, same 5 or more appearances, same goals, years that touch. */
export function sameSeasonTwice(career: Doc[], nameOf: (row: Doc) => string): [number, number][] {
  const pairs: [number, number][] = []
  career.forEach((a, y) => {
    if (a.season.includes('/') || !(a.apps >= 5)) return
    const year = Number(a.season)
    const s = career.findIndex((b, i) => {
      if (!b.season.includes('/') || b.apps !== a.apps || b.goals !== a.goals || pairs.some((p) => p[1] === i)) return false
      const start = Number(b.season.slice(0, 4))
      const [ka, kb] = [clubKey(nameOf(a)), clubKey(nameOf(b))]
      return (start === year || start === year - 1) && !!ka && !!kb && ((a.club && a.club === b.club) || ` ${ka} `.includes(` ${kb} `) || ` ${kb} `.includes(` ${ka} `))
    })
    if (s >= 0) pairs.push([y, s])
  })
  return pairs
}
