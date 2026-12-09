// A person's or a club's English Wikipedia page: its title from the file's `wikipedia` source, else from the Wikidata item's
// sitelink, and the plain text of its lead, each kept in scripts/out/cache/wikipedia/ so a rerun reads the page once.
import fs from 'node:fs'
import path from 'node:path'
import { OUT, sleep, type Doc } from './almanac.ts'

const API = 'https://en.wikipedia.org/w/api.php'
const UA = process.env.WIKIDATA_UA || 'almanac-research-scripts/1.0 (football almanac research)'
const DELAY_MS = Number(process.env.WIKIPEDIA_DELAY_MS) || 1000

/** The title a `wikipedia` source row links to, decoded, or undefined. */
export function titleOfSources(doc: Doc): string | undefined {
  const ref: string | undefined = doc.sources?.find((s: Doc) => s.type === 'wikipedia' && /en\.wikipedia\.org\/wiki\//.test(s.reference))?.reference
  return ref ? decodeURIComponent(ref.split('/wiki/')[1]).replace(/_/g, ' ') : undefined
}

export const pageUrl = (title: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2C/g, ',')}`

/** The plain text of a page's lead, or null when the page cannot be read. */
export async function lead(title: string): Promise<string | null> {
  const dir = path.join(OUT, 'cache', 'wikipedia')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${encodeURIComponent(title)}.txt`)
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8')
  const url = `${API}?action=query&prop=extracts&exintro=1&explaintext=1&redirects=1&format=json&titles=${encodeURIComponent(title)}`
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
    await sleep(DELAY_MS)
    if (!res.ok) return null
    const pages = ((await res.json()) as { query?: { pages?: Record<string, { extract?: string }> } }).query?.pages ?? {}
    const text = Object.values(pages)[0]?.extract
    if (!text) return null
    fs.writeFileSync(file, text)
    return text
  } catch {
    return null
  }
}
