// D74 — the "strip code fences, isolate the outermost JSON block, parse" dance was reimplemented
// independently in 5 places (lib/semantic.ts, lib/review.ts, auto-rate-d22.mts,
// factcheck-sonar.mts, d24-rank-llm.mts) with tiny, unintentional divergences between copies.
// One shared, tested implementation. Zero DB access, zero network — pure string→value parsing,
// same convention as validate.ts/audit.ts.
const FENCE_RE = /```json\s*\n?|```\s*\n?/gi

// Isolate the outermost `open...close` block in `content` (after stripping ```/```json fences),
// e.g. extractJsonBlock(text, '{', '}') for an object, ('[', ']') for an array. Returns null if
// no plausible block is found — never throws.
export function extractJsonBlock(content: string, open: '{' | '[', close: '}' | ']'): string | null {
  if (!content) return null
  const stripped = content.trim().replace(FENCE_RE, '')
  const b1 = stripped.indexOf(open)
  const b2 = stripped.lastIndexOf(close)
  if (b1 < 0 || b2 <= b1) return null
  return stripped.slice(b1, b2 + 1).trim()
}

// Extract + parse a JSON OBJECT from LLM output that may have markdown fences or prose around it.
// Returns null on any failure (missing block, malformed JSON, or a non-object value) — never throws.
export function parseJsonObject(content: string): Record<string, unknown> | null {
  const block = extractJsonBlock(content, '{', '}')
  if (!block) return null
  try {
    const parsed = JSON.parse(block)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

// Extract + parse a JSON ARRAY from LLM output that may have markdown fences or prose around it.
// Returns null on any failure — never throws.
export function parseJsonArray(content: string): unknown[] | null {
  const block = extractJsonBlock(content, '[', ']')
  if (!block) return null
  try {
    const parsed = JSON.parse(block)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}
