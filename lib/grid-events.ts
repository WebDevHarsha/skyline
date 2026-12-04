import { PassThrough, Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createInterface } from 'node:readline'
import * as zlib from 'node:zlib'

const DATASET_URL = 'https://raw.githubusercontent.com/cloud9esports/stl-hackathon-2026-grid-starter/main/val/events_2972936_grid.jsonl.zst'
export const DEFAULT_EVENT_LIMIT = 25
export const MAX_EVENT_LIMIT = 100

type EventBatchOptions = {
  offset: number
  limit: number
}

export type EventBatch = EventBatchOptions & {
  events: unknown[]
  hasMore: boolean
  nextOffset: number
}

export class GridEventsError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code: string) {
    super(message)
    this.name = 'GridEventsError'
    this.status = status
    this.code = code
  }
}

function createZstdDecoder() {
  const zlibWithZstd = zlib as typeof zlib & { createZstdDecompress: () => Transform }

  if (typeof zlibWithZstd.createZstdDecompress !== 'function') {
    throw new GridEventsError('This Node.js version does not support Zstandard decompression.', 500, 'zstd_unavailable')
  }

  return zlibWithZstd.createZstdDecompress()
}

export async function readEventBatch(
  { offset, limit }: EventBatchOptions,
  fetcher: typeof fetch = fetch,
): Promise<EventBatch> {
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new GridEventsError('Offset must be a non-negative integer.', 400, 'invalid_offset')
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_EVENT_LIMIT) {
    throw new GridEventsError(`Limit must be between 1 and ${MAX_EVENT_LIMIT}.`, 400, 'invalid_limit')
  }

  let response: Response
  try {
    response = await fetcher(DATASET_URL, { cache: 'no-store' })
  } catch {
    throw new GridEventsError('The event dataset could not be fetched from its public source.', 502, 'dataset_fetch_failed')
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new GridEventsError('The event dataset was not found at its public source.', 404, 'dataset_missing')
    }
    throw new GridEventsError('The public event dataset source is unavailable.', 502, 'dataset_fetch_failed')
  }
  if (!response.body) {
    throw new GridEventsError('The public event dataset source returned no data.', 502, 'dataset_fetch_failed')
  }

  const input = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)
  const decoder = createZstdDecoder()
  const output = new PassThrough()
  let inputError: Error | undefined
  let decodeError: Error | undefined

  input.once('error', (error) => { inputError = error })
  decoder.once('error', (error) => { decodeError = error })

  const decoding = pipeline(input, decoder, output)
  decoding.catch(() => undefined)

  const lines = createInterface({ input: output, crlfDelay: Infinity })
  const events: unknown[] = []
  let hasMore = false
  let eventIndex = 0
  let lineNumber = 0
  let malformedLine: number | undefined

  try {
    for await (const line of lines) {
      lineNumber += 1
      if (!line.trim()) continue

      let event: unknown
      try {
        event = JSON.parse(line)
      } catch {
        malformedLine ??= lineNumber
        continue
      }

      if (eventIndex >= offset && events.length < limit) {
        events.push(event)
      } else if (eventIndex >= offset + limit) {
        hasMore = true
      }

      eventIndex += 1
    }

    await decoding
  } catch {
    await decoding.catch(() => undefined)

    if (decodeError) {
      throw new GridEventsError('The event dataset could not be decompressed. Check that the Zstandard file is valid.', 422, 'decode_failed')
    }

    if (inputError) {
      throw new GridEventsError('The event dataset could not be read from its public source.', 502, 'dataset_read_failed')
    }

    throw new GridEventsError('The event dataset could not be processed.', 500, 'dataset_read_failed')
  }

  if (malformedLine !== undefined) {
    throw new GridEventsError(`The event dataset contains invalid JSON on line ${malformedLine}.`, 422, 'malformed_jsonl')
  }

  return { events, offset, limit, hasMore, nextOffset: offset + events.length }
}