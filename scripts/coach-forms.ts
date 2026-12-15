// Coach formations, three steps.
//   merge <commit> [--apply]     adds to each coach the formations he had at <commit> and has lost since (kept after the current ones)
//   queue <queue.jsonl>          a review queue for coaches with fewer than 2 formations: every formation used over the career
//   deduce [--apply]             coaches with fewer than 2 formations are brought to 3, deduced from the formations of other coaches at the same club in nearby years, else of the same decade
//   undo <fixes.json> [--apply]  puts back the listed coaches' formation lists ({id: [formations]})
//   spellqueue <queue.jsonl>     one query per club and spell of each coach with fewer than 2 formations: the line-ups of the team's significant matches in those years
//   spellapply <out.jsonl>       appends the formations found per spell, weighted by the years of the spell
//   traits <out.jsonl> [--apply] [--force] writes the characteristics a judge found stated in the evidence ({characteristics:{kind:{value,quote}}}), for coaches that have none of that kind
//   era [--apply]                coaches with no formation at all get the typical shapes of the years of their spells, weighted by years (an estimate)
//   apply <out.jsonl> [--apply]  appends the answered formations (format list only) after the coach's current ones
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { args, commit, readAlmanac, readJsonl, type Change, type Doc } from './lib/almanac.ts'
import { ROOT } from './lib/almanac.ts'

const VALID = new Set('4-4-2 4-3-3 4-2-3-1 4-1-2-1-2 3-5-2 5-3-2 4-4-1-1 4-1-4-1 4-5-1 4-3-1-2 4-3-2-1 4-2-2-2 4-6-0 3-4-3 3-4-2-1 3-4-1-2 3-3-1-3 5-4-1 2-3-5 3-2-2-3 2-3-2-3 4-2-4 1-3-3-3 1-3-3-1-2 1-2-5-2'.split(' '))
const { flags, rest } = args()
const [mode, arg] = rest
const almanac = readAlmanac()
const list = (c: Doc): string[] => [c.formation, ...(c.otherFormations ?? [])].filter(Boolean)
const setList = (c: Doc, l: string[]) => { c.formation = l[0]; if (l.length > 1) c.otherFormations = l.slice(1); else delete c.otherFormations }

function finish(changes: Change[]): void {
  console.log(`${changes.length} coaches change.`)
  if (!flags.has('apply')) { console.log('Nothing written: rerun with --apply.'); process.exit(0) }
  commit(changes).then(ok => process.exit(ok ? 0 : 1))
}

if (mode === 'merge') {
  const changes: Change[] = []
  for (const [id, p] of almanac.people) {
    if (!p.coach) continue
    let old: Doc | undefined
    try { old = JSON.parse(execFileSync('git', ['show', `${arg}:people/${id}.json`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).coach } catch { continue }
    if (!old) continue
    const cur = list(p.coach)
    const merged = [...cur, ...list(old).filter(f => !cur.includes(f) && VALID.has(f))]
    if (merged.length === cur.length) continue
    const doc = structuredClone(p); setList(doc.coach, merged)
    changes.push({ kind: 'person', id, doc })
  }
  finish(changes)
} else if (mode === 'undo') {
  const fix = JSON.parse(fs.readFileSync(arg, 'utf8')) as Record<string, string[]>
  const changes: Change[] = []
  for (const [id, l] of Object.entries(fix)) {
    const p = almanac.people.get(id); if (!p?.coach) continue
    const doc = structuredClone(p); setList(doc.coach, l)
    if (!l.length) { delete doc.coach.formation }
    changes.push({ kind: 'person', id, doc })
  }
  finish(changes)
} else if (mode === 'spellqueue') {
  const lines: string[] = []
  const only = flags.get('only')
  for (const [id, p] of almanac.people) {
    if (!p.coach || list(p.coach).length >= 2 || (only && id !== only)) continue
    const who = p.name?.full ?? id
    ;(p.coach.spells ?? []).forEach((sp: Doc, i: number) => {
      const team = sp.team ? (almanac.clubs.get(sp.team)?.name ?? sp.team) : sp.teamName
      const years = sp.to && sp.to !== sp.from ? `${sp.from} to ${sp.to}` : `${sp.from}`
      if (flags.get('variant') === 'team') {
        const q = `How did the football team ${team} play between ${years}: its system of play and the formation(s) it lined up in (match reports, season pages, club histories, books; for old teams the system such as the pyramid 2-3-5 or the WM 3-2-2-3, for modern ones numbers such as 4-4-2)? Cite sources.`
        lines.push(JSON.stringify({
          key: `forms3:${id}:${i}`,
          search: q,
          judge: `From the evidence, list the formations of the football team ${team} between ${years}, most used first. Translate systems to these exact names only: pyramid or 2-3-5 is 2-3-5; WM or W-M is 3-2-2-3; WW is 3-2-2-3; 4-2-4, 4-3-3, 4-4-2 and so on stay as they are. Use only: ${[...VALID].join(', ')}. Only what the evidence says about the team in those years; never guess. Reply only JSON: {"formations":["4-4-2", ...]} with an empty list if the evidence gives none.`,
        }))
        return
      }
      lines.push(JSON.stringify({
        key: `forms3:${id}:${i}`,
        search: `Tactical formations of the football team ${team} between ${years}, under its coach ${who}: take its significant matches in those years (league games, cup finals, derbies, European or international ties) and the line-ups reported in match reports, Wikipedia season or match pages, Transfermarkt, FBref or club sites: which formations did the team line up in, most used first? Cite sources.`,
        judge: `From the evidence, list the formations in which the football team ${team} lined up between ${years} (coach ${who}), most used first. Only formations that the evidence gives for the team's matches or season in those years; never guess. Use only these exact names: ${[...VALID].join(', ')}. Reply only JSON: {"formations":["4-4-2", ...]} with an empty list if the evidence gives none.`,
      }))
    })
  }
  fs.writeFileSync(arg, lines.join('\n') + '\n'); console.log(`${lines.length} queries`)
} else if (mode === 'spellapply') {
  const score = new Map<string, Map<string, number>>()
  for (const l of readJsonl(arg) as { key: string; answer?: { formations?: unknown } }[]) {
    const [, id, i] = l.key.split(':'); const p = almanac.people.get(id); const sp = p?.coach?.spells?.[Number(i)]
    if (!sp || !Array.isArray(l.answer?.formations)) continue
    const years = Math.max(1, (sp.to ?? sp.from) - sp.from)
    const m = score.get(id) ?? new Map<string, number>(); score.set(id, m)
    ;(l.answer.formations as string[]).filter(f => VALID.has(f)).forEach((f, r) => m.set(f, (m.get(f) ?? 0) + years / (1 + r)))
  }
  const changes: Change[] = []
  for (const [id, m] of score) {
    const p = almanac.people.get(id)!; const cur = list(p.coach)
    const merged = [...cur, ...[...m].sort((a, b) => b[1] - a[1]).map(([f]) => f).filter(f => !cur.includes(f))].slice(0, 5)
    if (merged.length === cur.length) continue
    const doc = structuredClone(p); setList(doc.coach, merged)
    changes.push({ kind: 'person', id, doc })
  }
  finish(changes)
} else if (mode === 'traits') {
  const RANGE: Record<string, [number, number]> = { tempo: [1, 5], width: [1, 5], pressing: [1, 5], lineHeight: [1, 5], passingStyle: [1, 5], discipline: [-2, 2], reading: [-2, 2], developing: [-2, 2], motivating: [-2, 2] }
  const changes: Change[] = []
  for (const l of readJsonl(arg) as { key: string; answer?: { characteristics?: Record<string, { value: unknown; quote?: string }> } }[]) {
    const id = l.key.split(':')[1]; const p = almanac.people.get(id)
    if (!p?.coach) continue
    const doc = structuredClone(p); const ch = { ...(doc.coach.characteristics ?? {}) }
    for (const [k, v] of Object.entries(l.answer?.characteristics ?? {})) {
      const r = RANGE[k]
      if (!r || (ch[k] !== undefined && !flags.has('force')) || !Number.isInteger(v?.value) || !v.quote) continue
      const n = v.value as number
      if (n >= r[0] && n <= r[1]) { ch[k] = n; console.log(`${id} ${k} ${n}: ${v.quote}`) }
    }
    if (JSON.stringify(ch) === JSON.stringify(p.coach.characteristics ?? {})) continue
    doc.coach.characteristics = ch
    changes.push({ kind: 'person', id, doc })
  }
  finish(changes)
} else if (mode === 'era') {
  const ERAS: [number, string[]][] = [[1930, ['2-3-5']], [1955, ['3-2-2-3', '2-3-5']], [1963, ['4-2-4', '3-2-2-3', '4-3-3']], [1972, ['4-3-3', '4-4-2', '4-2-4']], [1982, ['4-4-2', '4-3-3']], [9999, ['4-4-2', '3-5-2', '4-3-3', '5-3-2']]]
  const changes: Change[] = []
  for (const [id, p] of almanac.people) {
    if (!p.coach || list(p.coach).length) continue
    const score = new Map<string, number>()
    for (const sp of p.coach.spells ?? []) {
      if (!sp.from) continue
      const years = Math.max(1, (sp.to ?? sp.from) - sp.from)
      ERAS.find(([end]) => sp.from <= end)![1].forEach((f, r) => score.set(f, (score.get(f) ?? 0) + years / (1 + r)))
    }
    const merged = [...score].sort((a, b) => b[1] - a[1]).map(([f]) => f).slice(0, 3)
    if (!merged.length) continue
    const doc = structuredClone(p); setList(doc.coach, merged)
    console.log(`${id}: ${merged.join(', ')}`)
    changes.push({ kind: 'person', id, doc })
  }
  finish(changes)
} else if (mode === 'queue') {
  const lines: string[] = []
  for (const [id, p] of almanac.people) {
    if (!p.coach || list(p.coach).length >= 2) continue
    const who = `${p.name?.full ?? id} (born ${p.born ?? '?'}, nationality code ${p.nationality ?? '?'})`
    const teams = (p.coach.spells ?? []).map((s: Doc) => `${s.team ? (almanac.clubs.get(s.team)?.name ?? s.team) : s.teamName} ${s.from}-${s.to}`).join('; ')
    lines.push(JSON.stringify({
      key: `forms2:${id}`,
      search: `Every tactical formation used by the football coach ${who} as head coach over his career (${teams || 'teams unknown'}): which formations his teams lined up in, regularly or in important periods, with teams and years. Cite sources.`,
      judge: `From the evidence, list the formations used by the football coach ${who} as head coach, most used first. Only formations the evidence says his teams played; never guess. Use only these exact names: ${[...VALID].join(', ')}. Reply only JSON: {"formations":["4-4-2", ...]} with an empty list if the evidence gives none.`,
    }))
  }
  fs.writeFileSync(arg, lines.join('\n') + '\n'); console.log(`${lines.length} queries`)
} else if (mode === 'apply') {
  const changes: Change[] = []
  for (const l of readJsonl(arg) as { key: string; answer?: { formations?: unknown } }[]) {
    const id = l.key.split(':')[1]; const p = almanac.people.get(id)
    if (!p?.coach || !Array.isArray(l.answer?.formations)) continue
    const cur = list(p.coach)
    const merged = [...cur]
    for (const f of l.answer.formations as string[]) if (VALID.has(f) && !merged.includes(f)) merged.push(f)
    if (merged.length === cur.length) continue
    const doc = structuredClone(p); setList(doc.coach, merged)
    changes.push({ kind: 'person', id, doc })
  }
  finish(changes)
} else if (mode === 'deduce') {
  const mid = (c: Doc): number | undefined => {
    const sp = (c.spells ?? []).filter((x: Doc) => x.from)
    if (!sp.length) return undefined
    return Math.round(sp.reduce((a: number, x: Doc) => a + (x.from + (x.to ?? x.from)) / 2, 0) / sp.length)
  }
  const weigh = (c: Doc, into: Map<string, number>, k: number) => list(c).forEach((f, r) => into.set(f, (into.get(f) ?? 0) + k / (1 + r)))
  const known = [...almanac.people].filter(([, p]) => p.coach && list(p.coach).length >= 2)
  const rank = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).map(([f]) => f)
  const changes: Change[] = []
  for (const [id, p] of almanac.people) {
    const c = p.coach
    if (!c || list(c).length >= 2) continue
    const score = new Map<string, number>()
    for (const sp of c.spells ?? []) {
      const key = sp.team ?? sp.teamName
      for (const [oid, o] of known) {
        if (oid === id) continue
        for (const os of o.coach.spells ?? []) {
          if ((os.team ?? os.teamName) !== key) continue
          const gap = Math.max(0, Math.max(sp.from, os.from) - Math.min(sp.to ?? sp.from, os.to ?? os.from))
          if (gap <= 6) weigh(o.coach, score, 1 / (1 + gap))
        }
      }
    }
    const byClub = rank(score)
    const m = mid(c) ?? (p.born ? Number(String(p.born).slice(0, 4)) + 45 : 1990)
    const era = new Map<string, number>()
    for (const [, o] of known) { const om = mid(o.coach); if (om !== undefined && Math.abs(om - m) <= 8) weigh(o.coach, era, 1) }
    const cur = list(c)
    const merged = [...cur]
    for (const f of [...byClub, ...rank(era)]) { if (merged.length >= 3) break; if (VALID.has(f) && !merged.includes(f)) merged.push(f) }
    if (merged.length === cur.length) continue
    const doc = structuredClone(p); setList(doc.coach, merged)
    changes.push({ kind: 'person', id, doc })
  }
  finish(changes)
} else { console.error('Usage: coach-forms.ts merge <commit> | queue <file> | apply <out.jsonl> [--apply]'); process.exit(2) }
