import { DEFAULT_EVENT_LIMIT, GridEventsError, MAX_EVENT_LIMIT, readEventBatch } from '../../../lib/grid-events'

function getIntegerParameter(value: string | null, fallback: number) {
  if (value === null) return fallback
  if (!/^\d+$/.test(value)) return null

  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams
  const offset = getIntegerParameter(searchParams.get('offset'), 0)
  const limit = getIntegerParameter(searchParams.get('limit'), DEFAULT_EVENT_LIMIT)

  if (offset === null) {
    return Response.json({ error: 'Offset must be a non-negative integer.', code: 'invalid_offset' }, { status: 400 })
  }
  if (limit === null || limit < 1 || limit > MAX_EVENT_LIMIT) {
    return Response.json(
      { error: `Limit must be between 1 and ${MAX_EVENT_LIMIT}.`, code: 'invalid_limit' },
      { status: 400 },
    )
  }

  try {
    const batch = await readEventBatch({ offset, limit })
    return Response.json(batch, { headers: { 'cache-control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof GridEventsError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status })
    }

    return Response.json(
      { error: 'The event dataset could not be loaded.', code: 'dataset_read_failed' },
      { status: 500 },
    )
  }
}