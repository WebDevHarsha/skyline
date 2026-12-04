import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import test from 'node:test'
import { GridEventsError, readEventBatch } from './grid-events.ts'

async function createDataset(contents) {
  const directory = await mkdtemp(join(tmpdir(), 'grid-events-test-'))
  const datasetPath = join(directory, 'val', 'events_2748743_grid.jsonl.zst')
  await mkdir(join(directory, 'val'))
  await writeFile(datasetPath, contents)
  return { directory, datasetPath }
}

test('reads JSONL envelopes in file order and returns bounded batches', async () => {
  const records = [
    { event: 1 },
    { event: 2 },
    { event: 3 },
  ]
  const fixture = await createDataset(zstdCompressSync(Buffer.from(records.map((record) => JSON.stringify(record)).join('\n'))))

  try {
    const first = await readEventBatch({ offset: 0, limit: 2 }, fixture.directory)
    const second = await readEventBatch({ offset: first.nextOffset, limit: 2 }, fixture.directory)

    assert.deepEqual(first.events, records.slice(0, 2))
    assert.equal(first.hasMore, true)
    assert.equal(first.nextOffset, 2)
    assert.deepEqual(second.events, records.slice(2))
    assert.equal(second.hasMore, false)
  } finally {
    await rm(fixture.directory, { recursive: true, force: true })
  }
})

test('reports malformed JSONL without exposing the dataset path', async () => {
  const fixture = await createDataset(zstdCompressSync(Buffer.from('{"ok":true}\nnot-json\n')))

  try {
    await assert.rejects(
      readEventBatch({ offset: 0, limit: 10 }, fixture.directory),
      (error) => {
        assert.ok(error instanceof GridEventsError)
        assert.equal(error.code, 'malformed_jsonl')
        assert.match(error.message, /line 2/)
        assert.equal(error.message.includes(fixture.directory), false)
        return true
      },
    )
  } finally {
    await rm(fixture.directory, { recursive: true, force: true })
  }
})

test('reports a missing dataset without exposing local paths', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'grid-events-missing-'))

  try {
    await assert.rejects(
      readEventBatch({ offset: 0, limit: 10 }, directory),
      (error) => {
        assert.ok(error instanceof GridEventsError)
        assert.equal(error.code, 'dataset_missing')
        assert.equal(error.message.includes(directory), false)
        return true
      },
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('reports invalid Zstandard data clearly', async () => {
  const fixture = await createDataset(Buffer.from('not-zstandard'))

  try {
    await assert.rejects(
      readEventBatch({ offset: 0, limit: 10 }, fixture.directory),
      (error) => error instanceof GridEventsError && error.code === 'decode_failed',
    )
  } finally {
    await rm(fixture.directory, { recursive: true, force: true })
  }
})