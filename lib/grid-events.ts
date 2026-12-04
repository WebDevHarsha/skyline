import { createReadStream } from 'node:fs'
import { join, resolve } from 'node:path'
import { PassThrough, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createInterface } from 'node:readline'
import * as zlib from 'node:zlib'

const DATASET_RELATIVE_PATH = join('val', 'events_2748743_grid.jsonl.zst')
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

function getDatasetPath(dataDirectory = process.env.STL_DATA_DIR) {
  const root = dataDirectory?.trim()
    ? resolve(dataDirectory)
    : resolve(process.cwd(), '..', 'stl-hackathon-2026-grid-starter')

  return join(root, DATASET_RELATIVE_PATH)
}

function createZstdDecoder() {
  const zlibWithZstd = zlib as typeof zlib & { createZstdDecompress: () => Transform }

  if (typeof zlibWithZstd.createZstdDecompress !== 'function') {
    throw new GridEventsError('This Node.js version does not support Zstandard decompression.', 500, 'zstd_unavailable')
  }

  return zlibWithZstd.createZstdDecompress()
}

function getErrorCode(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : ''
}

export async function readEventBatch(
  { offset, limit }: EventBatchOptions,
  dataDirectory?: string,
): Promise<EventBatch> {
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new GridEventsError('Offset must be a non-negative integer.', 400, 'invalid_offset')
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_EVENT_LIMIT) {
    throw new GridEventsError(`Limit must be between 1 and ${MAX_EVENT_LIMIT}.`, 400, 'invalid_limit')
  }

  const input = createReadStream(getDatasetPath(dataDirectory))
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

    if (getErrorCode(inputError) === 'ENOENT') {
      throw new GridEventsError(
        'The event dataset was not found. Place the GRID starter checkout beside this project or set STL_DATA_DIR.',
        404,
        'dataset_missing',
      )
    }
    if (decodeError) {
      throw new GridEventsError('The event dataset could not be decompressed. Check that the Zstandard file is valid.', 422, 'decode_failed')
    }

    throw new GridEventsError('The event dataset could not be read.', 500, 'dataset_read_failed')
  }

  if (malformedLine !== undefined) {
    throw new GridEventsError(`The event dataset contains invalid JSON on line ${malformedLine}.`, 422, 'malformed_jsonl')
  }

  return { events, offset, limit, hasMore, nextOffset: offset + events.length }
}