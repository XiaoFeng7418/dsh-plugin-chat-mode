import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatFetch, formatSearch, webToolDefinitions } from '../src/webtools.js'

const url = 'https://example.test/a'

test('web_fetch does not contact the provider after cancellation', async () => {
  let calls = 0
  const [, fetch] = webToolDefinitions({ async fetch() { calls++ } })
  const signal = AbortSignal.abort(new Error('cancelled'))
  await assert.rejects(fetch.execute({ url }, { signal }), error => error === signal.reason)
  assert.equal(calls, 0)
})

for (const [index, method, args] of /** @type {const} */ ([
  [0, 'search', { queries: ['only'] }],
  [1, 'fetch', { url }],
])) {
  test('web_' + method + ' discards a final result received after cancellation', async () => {
    const controller = new AbortController()
    const tool = webToolDefinitions({ async [method](_, signal) {
      assert.equal(signal, controller.signal)
      controller.abort()
      return { sources: [], body: { content: 'late' } }
    } })[index]
    await assert.rejects(tool.execute(args, { signal: controller.signal }), { name: 'AbortError' })
  })
}

test('web_search can cancel a pending provider that ignores the signal', async () => {
  const controller = new AbortController()
  const [search] = webToolDefinitions({ search: () => new Promise(() => {}) })
  const pending = search.execute({ queries: ['first'] }, { signal: controller.signal })
  controller.abort(new Error('stop'))
  const nextTurn = new Promise(resolve => setImmediate(resolve))
  await assert.rejects(Promise.race([pending, nextTurn]), error => error === controller.signal.reason)
})

test('web_search retains results around a failed query without leaking provider details', async () => {
  const [search] = webToolDefinitions({ async search({ query }) {
    if (query === 'bad') throw new Error('private provider details')
    return { content: 'answer:' + query }
  } })
  const { text } = await search.execute({ queries: ['first', 'bad', 'last'] })
  assert.match(text, /answer:first.*bad.*failed.*answer:last/is)
  assert.doesNotMatch(text, /private provider details/)
})

test('web_search tries all queries but still rejects when every query fails', async () => {
  const calls = []
  const [search] = webToolDefinitions({ async search({ query }) {
    calls.push(query)
    throw new Error('unavailable')
  } })
  await assert.rejects(search.execute({ queries: ['first', 'second'] }), /unavailable/)
  assert.deepEqual(calls, ['first', 'second'])
})

test('web_search never treats a provider AbortError as a partial failure', async () => {
  const calls = []
  const [search] = webToolDefinitions({ async search({ query }) {
    calls.push(query)
    if (query === 'cancel') throw new DOMException('stop', 'AbortError')
    return { sources: [] }
  } })
  await assert.rejects(search.execute({ queries: ['ok', 'cancel', 'later'] }), { name: 'AbortError' })
  assert.deepEqual(calls, ['ok', 'cancel'])
})

test('web_search trims and deduplicates before taking ten distinct queries', async () => {
  const calls = []
  const [search] = webToolDefinitions({ async search({ query }) {
    calls.push(query)
    return { sources: [] }
  } })
  await search.execute({ queries: [' a ', null, '', 'a', ...'abcdefghijk'] })
  assert.deepEqual(calls, [...'abcdefghij'])
})

test('web_search enforces maxResults on distinct usable sources even if the provider ignores it', async () => {
  const [search] = webToolDefinitions({ async search() {
    return { sources: [
      null, { url: ' ' }, { url, title: 'First' }, { url: ' ' + url + ' ', title: 'Duplicate' },
      { url: 'https://example.test/b', title: 'Second' }, { url: 'https://example.test/c', title: 'Extra' },
    ] }
  } }, { maxResults: 2 })
  const { text } = await search.execute({ queries: ['q'] })
  assert.match(text, /1\. First.*2\. Second.*truncated/s)
  assert.doesNotMatch(text, /undefined|Duplicate|Extra/)
})

test('a content-only search does not contradict its own result', () => {
  assert.doesNotMatch(formatSearch('q', { content: 'answer' }), /No results found/)
  assert.match(formatSearch('q', { sources: [] }), /No results found/)
})

test('web_search bounds provider text across queries and preserves the notice and citation prompt', async () => {
  const [search] = webToolDefinitions({ async search({ query }) {
    const large = 'X'.repeat(500)
    return query === 'one' ? { content: large } : { sources: [{ url, title: 'title', snippet: large }] }
  } }, { maxChars: 100 })
  const { text } = await search.execute({ queries: ['one', 'two'] })
  assert.ok((text.match(/X/g) ?? []).length <= 100)
  assert.match(text, /untrusted.*Search: one.*X+.*truncated.*Search: two.*example\.test.*X+.*truncated.*Cite the URLs/s)
})

test('fetch truncation neither splits a surrogate pair nor marks an exact fit', () => {
  const result = { body: { content: 'A😀' } }
  assert.match(formatFetch(url, result, 2), /\nA\n…\(truncated\)$/)
  assert.match(formatFetch(url, result, 3), /\nA😀$/)
})

test('positive fractional limits never turn into zero results or zero characters', async () => {
  const [search, fetch] = webToolDefinitions({
    async search({ maxResults }) { return { content: String(maxResults) } },
    async fetch() { return { body: { content: 'ab' } } },
  }, { maxResults: 0.5, maxChars: 0.5 })
  assert.match((await search.execute({ queries: ['q'] })).text, /^1$/m)
  assert.match((await fetch.execute({ url })).text, /^a$/m)
})

test('long content cannot crowd out or split a citation URL', async () => {
  const [search] = webToolDefinitions({ async search() {
    return { content: 'z'.repeat(500), sources: [{ url, title: 'z'.repeat(500) }] }
  } }, { maxChars: 50 })
  const { text } = await search.execute({ queries: ['q'] })
  assert.ok(text.includes(url))
  assert.ok((text.match(/z/g) ?? []).length <= 50 - url.length)
})

test('web_search does not round away the entire budget on small batches', async () => {
  const [search] = webToolDefinitions({ async search() { return { content: 'XX' } } }, { maxChars: 1 })
  const { text } = await search.execute({ queries: ['one', 'two'] })
  assert.equal(text.match(/X/g)?.length, 1)
})
