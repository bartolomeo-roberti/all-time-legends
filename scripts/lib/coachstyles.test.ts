// Unit tests for the coach characteristics helpers: parsing judge files, merging judge values, the seeded estimate,
// filling missing values, agreement, and the rerun rule.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHARACTERISTICS,
  METHODS,
  SLIDERS,
  TRAITS,
  agreement,
  estimate,
  fillStyles,
  isCharacteristic,
  mergeValue,
  parseJudge,
  rerunCharacteristics,
  type Characteristic,
  type CharacteristicValues,
  type EstimateFacts,
  type JudgeFile,
} from './coachstyles.ts'

const VALUES = '1 2 3 4 5 1 - - 0 2'

test('CHARACTERISTICS lists the six sliders then the four traits', () => {
  assert.deepEqual([...SLIDERS], ['tempo', 'width', 'pressing', 'lineHeight', 'passingStyle', 'mentality'])
  assert.deepEqual([...TRAITS], ['discipline', 'reading', 'developing', 'motivating'])
  assert.deepEqual([...CHARACTERISTICS], [...SLIDERS, ...TRAITS])
  assert.equal(CHARACTERISTICS.length, 10)
  for (const value of [1, 2, 3, 4, 5]) assert.equal(isCharacteristic('tempo', value), true)
  for (const value of [0, 6, 2.5, '3', undefined, null]) assert.equal(isCharacteristic('tempo', value), false)
  for (const value of [-2, -1, 0, 1, 2]) assert.equal(isCharacteristic('reading', value), true)
  for (const value of [-3, 3, 0.5, '0', undefined]) assert.equal(isCharacteristic('reading', value), false)
  assert.equal(isCharacteristic('unknown', 3), false)
})

test('METHODS lists the four styles methods', () => {
  assert.deepEqual([...METHODS], ['italian-serie-b', 'judged', 'read', 'estimated'])
})

test('parseJudge reads levels, missing values and blank lines', () => {
  const parsed = parseJudge(`\n\nfirst-1|K|${VALUES}\nsecond-2|U|- - - - - - -2 -1 0 1\n`)
  assert.equal(parsed.size, 2)
  assert.deepEqual(parsed.get('first-1'), {
    level: 'K',
    values: {
      tempo: 1,
      width: 2,
      pressing: 3,
      lineHeight: 4,
      passingStyle: 5,
      mentality: 1,
      developing: 0,
      motivating: 2,
    },
  })
  assert.deepEqual(parsed.get('second-2'), {
    level: 'U',
    values: { discipline: -2, reading: -1, developing: 0, motivating: 1 },
  })
})

test('parseJudge throws naming the line for a bad line, level, count, value or repeated id', () => {
  const cases: [string, RegExp][] = [
    [`first|K|${VALUES}\nbad line`, /line 2/],
    [`first|K|${VALUES}\nsecond|X|${VALUES}`, /line 2/],
    [`first|K|${VALUES}\nsecond|P|1 2 3`, /line 2/],
    [`first|K|${VALUES}\nsecond|P|6 2 3 4 5 1 0 0 0 0`, /line 2/],
    [`first|K|${VALUES}\nsecond|P|1 2 3 4 5 1 0 0 0 3`, /line 2/],
    [`first|K|${VALUES}\nsecond|P|1 2.5 3 4 5 1 0 0 0 0`, /line 2/],
    [`first|K|${VALUES}\nsecond|P|1 2 3 4 5 1 x 0 0 0`, /line 2/],
    [`first|K|${VALUES}\nfirst|P|${VALUES}`, /line 2/],
  ]
  for (const [text, pattern] of cases) {
    assert.throws(() => parseJudge(text), (error: unknown) => {
      assert.ok(error instanceof Error)
      assert.match(error.message, pattern)
      return true
    })
  }
})

test('mergeValue keeps one value, refuses a gap of two or more, and settles a gap of one', () => {
  assert.equal(mergeValue(undefined, undefined, 'K', 'P', 3), undefined)
  assert.equal(mergeValue(3, undefined, 'U', 'K', 3), 3)
  assert.equal(mergeValue(undefined, 2, 'K', 'U', 3), 2)
  assert.equal(mergeValue(4, 4, 'U', 'K', 3), 4)
  assert.equal(mergeValue(1, 3, 'K', 'K', 3), 'disagree')
  assert.equal(mergeValue(-2, 1, 'K', 'K', 0), 'disagree')
  assert.equal(mergeValue(2, 3, 'K', 'U', 3), 2)
  assert.equal(mergeValue(2, 3, 'U', 'K', 3), 3)
  assert.equal(mergeValue(2, 3, 'P', 'U', 3), 2)
  assert.equal(mergeValue(2, 3, 'U', 'P', 3), 3)
  assert.equal(mergeValue(2, 3, 'P', 'P', 3), 3)
  assert.equal(mergeValue(3, 4, 'K', 'K', 3), 3)
  assert.equal(mergeValue(-1, 0, 'U', 'U', 0), 0)
  assert.equal(mergeValue(-2, -1, 'P', 'P', 0), -1)
  assert.equal(mergeValue(0, 1, 'K', 'K', 0), 0)
})

function factsOf(overrides: Partial<EstimateFacts> = {}): EstimateFacts {
  return { midYear: 2000, born: 1960, stars: 4, titles: 0, formations: [], ...overrides }
}

test('estimate is stable, integer, in range and never returns -0', () => {
  let zeroFound = false
  for (let i = 0; i < 300; i++) {
    const id = `coach-${i}`
    const facts = factsOf({ midYear: 1970 + (i % 50), stars: 1 + (i % 12) / 2, titles: i % 6 })
    for (const kind of CHARACTERISTICS) {
      const first = estimate(id, kind, facts)
      const second = estimate(id, kind, facts)
      assert.equal(first, second)
      assert.ok(Number.isInteger(first))
      assert.equal(Object.is(first, -0), false, `${id} ${kind} returned -0`)
      const range = (SLIDERS as readonly string[]).includes(kind) ? [1, 5] : [-2, 2]
      assert.ok(first >= range[0] && first <= range[1], `${id} ${kind} ${first} is out of range`)
      if (first === 0 && (TRAITS as readonly string[]).includes(kind)) zeroFound = true
    }
  }
  assert.ok(zeroFound, 'expected at least one trait estimate to be 0')
})

test('estimate moves with the first formation', () => {
  let moved = false
  for (let i = 0; i < 200 && !moved; i++) {
    const id = `formation-${i}`
    const plain = estimate(id, 'width', factsOf())
    const attacking = estimate(id, 'width', factsOf({ formations: ['4-3-3'] }))
    if (plain !== attacking) moved = true
  }
  assert.ok(moved, 'expected a formation to move at least one estimate')
})

function judge(id: string, level: 'K' | 'P' | 'U', values: CharacteristicValues = {}): JudgeFile {
  return new Map([[id, { level, values }]])
}

test('fillStyles takes file then sibling then fix then merged judges then the estimate', () => {
  const coaches = new Map([
    ['c-1', { characteristics: { tempo: 5 }, facts: factsOf() }],
    ['c-2', { characteristics: undefined, facts: factsOf() }],
  ])
  const judgeValues: CharacteristicValues = {
    width: 1,
    pressing: 1,
    lineHeight: 4,
    passingStyle: 4,
    mentality: 4,
    discipline: 1,
    reading: 1,
    developing: 1,
    motivating: 1,
  }
  const judgeA: JudgeFile = new Map([
    ['c-1', { level: 'K', values: judgeValues }],
    ['c-2', { level: 'U', values: {} }],
  ])
  const judgeB: JudgeFile = new Map([
    ['c-1', { level: 'U', values: { ...judgeValues, lineHeight: 3 } }],
    ['c-2', { level: 'U', values: {} }],
  ])
  const result = fillStyles({
    coaches,
    judgeA,
    judgeB,
    siblings: new Map([['c-1', { width: 2 }]]),
    fixes: { 'c-1': { pressing: 4 } },
  })
  assert.deepEqual([...result.added.keys()], ['c-1', 'c-2'])
  const one = result.added.get('c-1')!
  assert.equal(one.values.tempo, undefined)
  assert.equal(one.methods.tempo, undefined)
  assert.equal(one.values.width, 2)
  assert.equal(one.methods.width, 'italian-serie-b')
  assert.equal(one.values.pressing, 4)
  assert.equal(one.methods.pressing, 'read')
  assert.equal(one.values.lineHeight, 4)
  assert.equal(one.methods.lineHeight, 'judged')
  assert.equal(one.methods.mentality, 'judged')
  const two = result.added.get('c-2')!
  for (const kind of CHARACTERISTICS) {
    assert.equal(two.methods[kind], 'estimated')
    assert.equal(two.values[kind], estimate('c-2', kind, factsOf()))
  }
  assert.deepEqual(result.counts, { 'italian-serie-b': 1, judged: 7, read: 1, estimated: 10 })
  assert.deepEqual(result.disagreements, [])
})

test('fillStyles keeps file values untouched and leaves a fully filled coach out of added', () => {
  const full: Record<Characteristic, number> = {
    tempo: 3,
    width: 3,
    pressing: 3,
    lineHeight: 3,
    passingStyle: 3,
    mentality: 3,
    discipline: 0,
    reading: 0,
    developing: 0,
    motivating: 0,
  }
  const coaches = new Map([['c-1', { characteristics: full, facts: factsOf() }]])
  const result = fillStyles({ coaches, judgeA: judge('c-1', 'U'), judgeB: judge('c-1', 'U') })
  assert.equal(result.added.size, 0)
  assert.deepEqual(result.counts, { 'italian-serie-b': 0, judged: 0, read: 0, estimated: 0 })
  assert.deepEqual(result.disagreements, [])
})

test('fillStyles reports a disagreement and lets a higher priority value settle it', () => {
  const coaches = new Map([['c-1', { characteristics: undefined, facts: factsOf() }]])
  const judgeA = judge('c-1', 'K', { tempo: 5 })
  const judgeB = judge('c-1', 'U', { tempo: 1 })
  const result = fillStyles({ coaches, judgeA, judgeB })
  assert.deepEqual(result.disagreements, [{ id: 'c-1', kind: 'tempo', a: 5, b: 1 }])
  assert.equal(result.added.get('c-1')!.values.tempo, undefined)
  assert.equal(result.added.get('c-1')!.methods.tempo, undefined)

  const bySibling = fillStyles({ coaches, judgeA, judgeB, siblings: new Map([['c-1', { tempo: 3 }]]) })
  assert.deepEqual(bySibling.disagreements, [])
  assert.equal(bySibling.added.get('c-1')!.values.tempo, 3)
  assert.equal(bySibling.added.get('c-1')!.methods.tempo, 'italian-serie-b')

  const byFile = fillStyles({
    coaches: new Map([['c-1', { characteristics: { tempo: 2 }, facts: factsOf() }]]),
    judgeA,
    judgeB,
  })
  assert.deepEqual(byFile.disagreements, [])
  assert.equal(byFile.added.get('c-1')!.methods.tempo, undefined)

  const byFix = fillStyles({ coaches, judgeA, judgeB, fixes: { 'c-1': { tempo: 4 } } })
  assert.deepEqual(byFix.disagreements, [])
  assert.equal(byFix.added.get('c-1')!.values.tempo, 4)
  assert.equal(byFix.added.get('c-1')!.methods.tempo, 'read')
})

test('fillStyles throws naming every missing judge, bad fix and conflicting fix', () => {
  const coaches = new Map([['c-1', { characteristics: { tempo: 3 }, facts: factsOf() }]])
  assert.throws(
    () =>
      fillStyles({
        coaches,
        judgeA: new Map(),
        judgeB: new Map(),
        siblings: new Map([['c-1', { width: 2 }]]),
        fixes: {
          ghost: { tempo: 3 },
          'c-1': { tempo: 4, width: 4, nonsense: 1, pressing: 9 },
        },
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error)
      assert.match(error.message, /c-1: missing from judge a/)
      assert.match(error.message, /c-1: missing from judge b/)
      assert.match(error.message, /fixes ghost: unknown coach/)
      assert.match(error.message, /unknown characteristic nonsense/)
      assert.match(error.message, /pressing 9 is not an integer in range/)
      assert.match(error.message, /fix on tempo conflicts with the file value/)
      assert.match(error.message, /fix on width conflicts with the sibling value/)
      return true
    },
  )
})

test('agreement compares a judge with the values in the files per kind', () => {
  const coaches = new Map([
    ['c-1', { characteristics: { tempo: 4, width: 2, pressing: 3 }, facts: factsOf() }],
    ['c-2', { characteristics: undefined, facts: factsOf() }],
  ])
  const judge: JudgeFile = new Map([
    ['c-1', { level: 'K', values: { tempo: 4, width: 1, pressing: 1 } }],
    ['c-2', { level: 'U', values: { tempo: 5 } }],
  ])
  const rows = agreement({ coaches, judge })
  assert.equal(rows.length, 10)
  const byKind = Object.fromEntries(rows.map((row) => [row.kind, row]))
  assert.deepEqual(byKind.tempo, { kind: 'tempo', compared: 1, equal: 1, withinOne: 1 })
  assert.deepEqual(byKind.width, { kind: 'width', compared: 1, equal: 0, withinOne: 1 })
  assert.deepEqual(byKind.pressing, { kind: 'pressing', compared: 1, equal: 0, withinOne: 0 })
  assert.deepEqual(byKind.lineHeight, { kind: 'lineHeight', compared: 0, equal: 0, withinOne: 0 })
})

test('rerunCharacteristics drops listed values that still match and keeps hand corrections', () => {
  const listed: CharacteristicValues = { tempo: 3, width: 2 }
  assert.deepEqual(rerunCharacteristics({ tempo: 3, width: 4, pressing: 5 }, listed), { width: 4, pressing: 5 })
  assert.deepEqual(rerunCharacteristics({ tempo: 3, width: 2 }, listed), {})
  assert.deepEqual(rerunCharacteristics({ tempo: 3 }, undefined), { tempo: 3 })
  assert.equal(rerunCharacteristics(undefined, listed), undefined)
})
