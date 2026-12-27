import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

// Simulated inputs exercise boundaries outside the saved model responses.
function verifyBoundaries(analyze) {
  const line = (id, text) => JSON.stringify({ id, text })
  const row = (id, value) => line(id, '{"id":"P0001","score":' + value + '}')
  const first = row('A', 2)
  const second = row('B', 4.5)
  const batch = first + '\r\n' + second + '\r\n'
  const sample = file => readFileSync(new URL('sample/' + file, import.meta.url), 'utf8')
  const example = analyze(sample('replies.jsonl'), sample('originals.jsonl'))
  assert.equal(example.status, 'ready')
  assert.deepEqual(example.report, {
    products: 2,
    average: 3, // Per review, not the mean of the two product means.
    byProduct: [
      { product: 'P0001', reviews: 2, average: 2.25, lowScores: 1 },
      { product: 'P0002', reviews: 1, average: 4.5, lowScores: 0 }
    ],
    followUp: [{ id: 'a', product: 'P0001', score: 1 }]
  })
  assert.deepEqual(analyze(second + '\n' + first, batch).report.followUp, [
    { id: 'A', product: 'P0001', score: 2 }
  ])
  const wrapped = '\x60\x60\x60json\n{"id":"P0001","score":2}\n\x60\x60\x60'
  assert.equal(analyze(line('A', wrapped), first).status, 'ready')
  const extra = line('A', '{"id":"P0001","score":2,"note":"example"}')
  assert.equal(analyze(extra, first).status, 'ready')
  for (const [replies, references] of [
    ['', ''], [batch, first], [second, first], [first, batch], [first, extra],
    [first + '\n' + first, first], [first, first + '\n' + first],
    [first + '\n\n' + second, batch], [first, line('A', wrapped)],
    [first, row('A', 2.2)], [first, row('A', '2.00000000000000001')],
    [row(' ', 2), row(' ', 2)], [row('A\n', 2), row('A\n', 2)],
    [first.replace('{', '{"id":"B",'), first], [first, 'not JSON']
  ]) {
    const result = analyze(replies, references)
    assert.equal(result.status, 'invalid', replies + ' / ' + references)
    assert.equal(result.report, null)
    assert.ok(result.error)
  }
  for (const [text, reason] of [
    ['bad json', 'contract'], ['{"id":"P0001","score":3,"score":2}', 'contract'],
    ['{"id":"P0001","score":"2"}', 'contract'], ['{"id":"P0001","score":0}', 'contract'],
    ['{"id":"P0001","score":6}', 'contract'], ['{"id":"PX","score":2}', 'contract'],
    ['{"id":"P0001","score":2.00000000000000001}', 'half_star'],
    ['{"id":"P0001","score":2.1}', 'half_star'],
    ['{"id":"P0002","score":5}', 'mismatch']
  ]) {
    const result = analyze(line('A', text) + '\n' + second, batch)
    assert.equal(result.status, 'hold', text)
    assert.equal(result.report, null)
    assert.equal(result.verified, 1)
    assert.equal(result.verifiedLowScores, 0)
    assert.equal(result.quarantine[0].id, 'A')
    assert.equal(result.quarantine[0].reason, reason, text)
    if (reason === 'contract') assert.ok(result.quarantine[0].codes.length)
    if (reason === 'mismatch') assert.deepEqual(result.quarantine[0].fields, ['id', 'score'])
  }
}

// Independent arithmetic baseline for this frozen data set only. These saved
// replies contain plain JSON or a single Markdown JSON fence.
const records = text => text.trimEnd().split(/\r?\n/).map(line => JSON.parse(line))
function baseline(rows) {
  const byReview = new Map()
  const products = new Set()
  const followUp = []
  let sum = 0
  for (const { id, text } of rows) {
    const raw = text.trim().replace(/^\x60{3}json\s*|\s*\x60{3}$/g, '')
    const { id: product, score } = JSON.parse(raw)
    byReview.set(id, { product, score })
    products.add(product)
    sum += score
    if (score <= 2) followUp.push({ id, product, score })
  }
  return {
    byReview, followUp,
    totals: { products: products.size, average: sum / rows.length, lowScores: followUp.length }
  }
}

export function verify(analyze, replies, originals) {
  verifyBoundaries(analyze)
  const raw = records(replies)
  const expected = records(originals)
  const unchecked = baseline(raw)
  const trusted = baseline(expected)
  const result = analyze(replies, originals)
  assert.equal(result.status, 'hold')
  assert.equal(result.report, null)
  assert.equal(result.reviews, 100)
  assert.equal(result.formatPassed, 100)
  assert.equal(result.verified, 87)
  assert.equal(result.verifiedLowScores, 31)
  assert.equal(result.quarantine.length, 13)
  const misrouted = []
  const differences = []
  for (const [id, source] of trusted.byReview) {
    const observed = unchecked.byReview.get(id)
    const fields = []
    if (observed.product !== source.product) {
      fields.push('id')
      if (observed.score <= 2) {
        misrouted.push({ id, predicted: observed.product, expected: source.product, score: observed.score })
      }
    }
    if (observed.score !== source.score) fields.push('score')
    if (fields.length) differences.push({ id, reason: 'mismatch', fields })
  }
  assert.deepEqual(result.quarantine, differences)
  assert.deepEqual(misrouted.map(row => row.id), ['017', '047', '077'])
  assert.equal(unchecked.totals.lowScores, 34)
  assert.equal(trusted.totals.lowScores, 34)

  // Simulate staff confirming only held rows, then resubmit the *whole* batch.
  // This is a separate test input; the importer never changes a reply.
  const held = new Set(result.quarantine.map(row => row.id))
  const sourceRows = new Map(expected.map(row => [row.id, row]))
  const reviewed = raw.map(row => JSON.stringify(held.has(row.id) ? sourceRows.get(row.id) : row))
  const after = analyze(reviewed.join('\n'), originals)
  assert.equal(after.status, 'ready')
  assert.deepEqual(after.report.followUp, trusted.followUp)
  assert.equal(after.report.products, trusted.totals.products)
  // Each reference in this particular input belongs to a different product.
  assert.deepEqual(after.report.byProduct, Array.from(trusted.byReview.values(), ({ product, score }) => ({
    product, reviews: 1, average: score, lowScores: score <= 2 ? 1 : 0
  })))
  assert.equal(after.report.average, trusted.totals.average)
  return {
    scenario: 'Simulated product reviews, saved 1.5B B responses. No tickets sent.',
    replies: 'examples/paired-run/data/ratings-large-b.jsonl',
    originals: 'examples/paired-run/data/ratings-reference.jsonl',
    unchecked: unchecked.totals,
    source: trusted.totals,
    misrouted,
    productErrors: differences.filter(row => row.fields.includes('id')).length,
    scoreErrors: differences.filter(row => row.fields.includes('score')).length,
    quarantineCount: held.size,
    import: result,
    simulatedReview: {
      status: after.status, replaced: held.size, products: after.report.products,
      average: after.report.average, lowScores: after.report.followUp.length
    }
  }
}
