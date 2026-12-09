// The almanac folder, read and written through the Open Football Almanac's one canonical writer, so every file a script
// writes is in the canonical form `ofa validate` expects. The format's repository is found at OFA_DIR, else beside this one
// (../open-football-almanac).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export type Doc = Record<string, any>

/** The almanac's folder: the parent of scripts/. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
/** Where the scripts keep their queues, caches and logs; ignored by git. */
export const OUT = path.join(ROOT, 'scripts', 'out')

export function standardDir(): string {
  const dir = process.env.OFA_DIR ? path.resolve(process.env.OFA_DIR) : path.join(ROOT, '..', 'open-football-almanac')
  if (!fs.existsSync(path.join(dir, 'src', 'index.ts'))) throw new Error(`the format's repository is not at ${dir}: clone it beside this one, or set OFA_DIR`)
  return dir
}

interface Standard {
  serialize(kind: 'person' | 'club' | 'nation' | 'manifest', value: unknown): string
  writeIfChanged(file: string, text: string): boolean
  buildCommand(root: string): { refusals: { code: string; file: string; pointer: string; message: string }[]; written: string[] }
}
let standard: Standard | null = null
export async function loadStandard(): Promise<Standard> {
  standard ??= (await import(pathToFileURL(path.join(standardDir(), 'src', 'index.ts')).href)) as Standard
  return standard
}

export interface Almanac {
  manifest: Doc
  people: Map<string, Doc>
  clubs: Map<string, Doc>
}

/** Every person and club of the folder, by id. */
export function readAlmanac(root = ROOT): Almanac {
  const read = (sub: string) => {
    const docs = new Map<string, Doc>()
    for (const file of fs.readdirSync(path.join(root, sub)).filter((f) => f.endsWith('.json')).sort()) {
      docs.set(file.slice(0, -5), JSON.parse(fs.readFileSync(path.join(root, sub, file), 'utf8')))
    }
    return docs
  }
  return { manifest: JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')), people: read('people'), clubs: read('clubs') }
}

/** Writes one person or club in the canonical form; true when its bytes changed. */
export async function writeDoc(kind: 'person' | 'club', id: string, doc: Doc, root = ROOT): Promise<boolean> {
  const s = await loadStandard()
  return s.writeIfChanged(path.join(root, kind === 'person' ? 'people' : 'clubs', `${id}.json`), s.serialize(kind, doc))
}

export interface Change { kind: 'person' | 'club'; id: string; doc: Doc }

/**
 * Writes each change in the canonical form, then validates and builds. When the almanac is refused, every file this call
 * wrote goes back to its bytes before, a new file is removed, and build/almanac.json stays as it was.
 */
export async function commit(changes: Change[], root = ROOT): Promise<boolean> {
  const s = await loadStandard()
  const before = new Map<string, string | null>()
  let changed = 0
  for (const c of changes) {
    const file = path.join(root, c.kind === 'person' ? 'people' : 'clubs', `${c.id}.json`)
    if (!before.has(file)) before.set(file, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null)
    if (s.writeIfChanged(file, s.serialize(c.kind, c.doc))) changed++
  }
  if (!changed) {
    console.log('Nothing to write: every file already holds these values.')
    return true
  }
  console.log(`${changed} files written; validating and building.`)
  if (await build(root)) return true
  for (const [file, text] of before) {
    if (text === null) fs.rmSync(file, { force: true })
    else fs.writeFileSync(file, text)
  }
  console.error('Every file this run wrote is back as it was.')
  return false
}

const LETTERS: Readonly<Record<string, string>> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', ħ: 'h', ŧ: 't' }

/** A name as an id's words: Latin letters without accents, lowercase a-z and digits, apostrophes dropped, the rest hyphens. */
export function slug(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[ßæœøłđðþıħŧ]/g, (c) => LETTERS[c])
    .replace(/['’`ʻ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 70).replace(/-+$/, '')
}

/** A new file's id: the name's words and the year (a club with no founding year has none), then -2, -3 while the id is taken. */
export function newId(name: string, year: number | null, taken: (id: string) => boolean): string {
  const base = year == null ? slug(name) : `${slug(name)}-${year}`
  if (!taken(base)) return base
  for (let n = 2; ; n++) if (!taken(`${base}-${n}`)) return `${base}-${n}`
}

/** Validates and builds the almanac; prints each refusal and returns false when there is one. */
export async function build(root = ROOT): Promise<boolean> {
  const result = (await loadStandard()).buildCommand(root)
  for (const r of result.refusals.slice(0, 30)) console.error(`REFUSED ${r.code} ${r.file}${r.pointer} ${r.message}`)
  if (result.refusals.length) {
    console.error(`${result.refusals.length} refusals: build/almanac.json was not written.`)
    return false
  }
  console.log(result.written.length ? 'The almanac passes; build/almanac.json rewritten.' : 'The almanac passes; build/almanac.json unchanged.')
  return true
}

/** A person's or a club's Wikidata QID. */
export const qidOf = (doc: Doc): string | undefined => doc.sources?.find((s: Doc) => s.type === 'wikidata')?.reference

/** The rating scale: stars (0.5–7, half-steps) to the 0–255 rating the format stores, at the middle of each band, and back. */
export const MIDPOINTS = [7, 23, 42, 61, 80, 99, 118, 137, 156, 175, 194, 213, 232, 250]
export const ratingOf = (stars: number) => MIDPOINTS[Math.min(13, Math.max(0, Math.round(stars * 2) - 1))]
export const starsOf = (rating: number) => {
  const bounds = [14, 33, 52, 71, 90, 109, 128, 147, 166, 185, 204, 223, 242]
  return (bounds.filter((b) => rating >= b).length + 1) / 2
}

/** The format's roles as the research libraries' letters. */
export const ROLE_LETTER: Record<string, string> = { goalkeeper: 'P', defender: 'D', midfielder: 'M', forward: 'F' }

/** Wikidata's English labels of countries the format names otherwise, by the format's code. */
const LABEL_ALIASES: Readonly<Record<string, string>> = {
  'czech republic': 'CZE', turkey: 'TUR', 'united states of america': 'USA', "people's republic of china": 'CHN', china: 'CHN',
  'kingdom of the netherlands': 'NED', 'ivory coast': 'CIV', 'democratic republic of the congo': 'COD', 'cabo verde': 'CPV',
  'republic of the congo': 'CGO', 'east germany': 'GDR', 'west germany': 'FRG', 'german democratic republic': 'GDR',
  'federal republic of germany': 'FRG', 'socialist federal republic of yugoslavia': 'YUG', 'kingdom of yugoslavia': 'YUG',
  'federal republic of yugoslavia': 'YUG', 'south korea': 'KOR', 'north korea': 'PRK', 'republic of ireland': 'IRL', ireland: 'IRL',
  'russian federation': 'RUS', 'soviet union': 'URS', taiwan: 'TPE', 'north macedonia': 'MKD', eswatini: 'SWZ', tanzania: 'TAN',
}

/** The format's country names by code, and codes by name in lowercase (with Wikidata's other labels), from docs/format.md. */
export function countries(): { nameOf: Map<string, string>; codeOf: Map<string, string> } {
  const doc = fs.readFileSync(path.join(standardDir(), 'docs', 'format.md'), 'utf8')
  const nameOf = new Map<string, string>(), codeOf = new Map<string, string>()
  for (const m of doc.matchAll(/^\| `([A-Z]{3})` \| (.+?) \|$/gm)) {
    nameOf.set(m[1], m[2])
    codeOf.set(m[2].toLowerCase(), m[1])
  }
  for (const [label, code] of Object.entries(LABEL_ALIASES)) if (nameOf.has(code) && !codeOf.has(label)) codeOf.set(label, code)
  return { nameOf, codeOf }
}

export function readJsonl(file: string): Doc[] {
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
}
export function writeJsonl(file: string, rows: unknown[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, rows.map((r) => `${JSON.stringify(r)}\n`).join(''))
}
export function appendJsonl(file: string, row: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, `${JSON.stringify(row)}\n`)
}

/** The flags that take no value; every other `--name` takes the word after it, or `--name=value`. */
const SWITCHES = new Set(['write', 'apply', 'overwrite'])

/** The command line: `--name value` and `--switch`, the rest positional. */
export function args(argv = process.argv.slice(2)): { flags: Map<string, string | true>; rest: string[] } {
  const flags = new Map<string, string | true>(), rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { rest.push(a); continue }
    const [k, v] = a.slice(2).split('=', 2)
    if (v !== undefined) flags.set(k, v)
    else if (!SWITCHES.has(k) && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) flags.set(k, argv[++i])
    else flags.set(k, true)
  }
  return { flags, rest }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
