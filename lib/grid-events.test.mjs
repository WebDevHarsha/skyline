import assert from 'node:assert/strict'
import { zstdCompressSync } from 'node:zlib'
import test from 'node:test'
import { GridEventsError, readEventBatch } from './grid-events.ts'

function createFetcher(body, status = 200) {
  const requests = []
  return {
    requests,
    fetcher: async (url, options) => {
      requests.push({ url, options })
      return new Response(body, { status })
    },
  }
}

test('reads JSONL envelopes in file order and returns bounded batches', async () => {
  const records = [
    { event: 1 },
    { event: 2 },
    { event: 3 },
  ]
  const contents = zstdCompressSync(Buffer.from(records.map((record) => JSON.stringify(record)).join('\n')))
  const source = createFetcher(contents)
  const first = await readEventBatch({ offset: 0, limit: 2 }, source.fetcher)
  const second = await readEventBatch({ offset: first.nextOffset, limit: 2 }, source.fetcher)

  assert.deepEqual(first.events, records.slice(0, 2))
  assert.equal(first.hasMore, true)
  assert.equal(first.nextOffset, 2)
  assert.deepEqual(second.events, records.slice(2))
  assert.equal(second.hasMore, false)
  assert.equal(source.requests.length, 2)
  assert.equal(source.requests[0].url, 'https://raw.githubusercontent.com/cloud9esports/stl-hackathon-2026-grid-starter/main/val/events_2748743_grid.jsonl.zst')
  assert.equal(source.requests[0].options.cache, 'no-store')
})

test('reports malformed JSONL without exposing the source URL', async () => {
  const contents = zstdCompressSync(Buffer.from('{"ok":true}\nnot-json\n'))
  const source = createFetcher(contents)

  await assert.rejects(
    readEventBatch({ offset: 0, limit: 10 }, source.fetcher),
    (error) => {
      assert.ok(error instanceof GridEventsError)
      assert.equal(error.code, 'malformed_jsonl')
      assert.match(error.message, /line 2/)
      assert.equal(error.message.includes('raw.githubusercontent.com'), false)
      return true
    },
  )
})

test('reports a missing remote dataset without exposing the source URL', async () => {
  const source = createFetcher(null, 404)

  await assert.rejects(
    readEventBatch({ offset: 0, limit: 10 }, source.fetcher),
    (error) => {
      assert.ok(error instanceof GridEventsError)
      assert.equal(error.code, 'dataset_missing')
      assert.equal(error.message.includes('raw.githubusercontent.com'), false)
      return true
    },
  )
})

test('reports a remote fetch failure without exposing the underlying error', async () => {
  const fetcher = async () => {
    throw new Error('connection failed: https://raw.githubusercontent.com/private-path')
  }

  await assert.rejects(
    readEventBatch({ offset: 0, limit: 10 }, fetcher),
    (error) => {
      assert.ok(error instanceof GridEventsError)
      assert.equal(error.code, 'dataset_fetch_failed')
      assert.equal(error.message.includes('private-path'), false)
      return true
    },
  )
})

test('reports invalid Zstandard data clearly', async () => {
  const source = createFetcher(Buffer.from('not-zstandard'))

  await assert.rejects(
    readEventBatch({ offset: 0, limit: 10 }, source.fetcher),
    (error) => error instanceof GridEventsError && error.code === 'decode_failed',
  )
})