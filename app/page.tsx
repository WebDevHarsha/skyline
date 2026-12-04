'use client'

import { useEffect, useState } from 'react'

const PAGE_SIZE = 25

type EventBatch = {
  events?: unknown[]
  nextOffset?: number
  hasMore?: boolean
  error?: string
}

async function fetchEventBatch(offset: number): Promise<EventBatch> {
  const response = await fetch(`/api/events?offset=${offset}&limit=${PAGE_SIZE}`, { cache: 'no-store' })
  const payload = (await response.json()) as EventBatch

  if (!response.ok) throw new Error(payload.error || 'Could not load event data.')
  return payload
}

export default function Page() {
  const [events, setEvents] = useState<unknown[]>([])
  const [nextOffset, setNextOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  async function loadBatch(offset: number, append: boolean) {
    setIsLoading(true)
    setError('')

    try {
      const payload = await fetchEventBatch(offset)
      const batch = payload.events ?? []
      setEvents((current) => append ? [...current, ...batch] : batch)
      setNextOffset(payload.nextOffset ?? offset + batch.length)
      setHasMore(payload.hasMore ?? false)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load event data.')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    let isCurrent = true

    fetchEventBatch(0)
      .then((payload) => {
        if (!isCurrent) return
        const batch = payload.events ?? []
        setEvents(batch)
        setNextOffset(payload.nextOffset ?? batch.length)
        setHasMore(payload.hasMore ?? false)
      })
      .catch((loadError: unknown) => {
        if (isCurrent) setError(loadError instanceof Error ? loadError.message : 'Could not load event data.')
      })
      .finally(() => {
        if (isCurrent) setIsLoading(false)
      })

    return () => {
      isCurrent = false
    }
  }, [])

  return (
    <main>
      <h1>GRID event data</h1>
      <p>val/events_2748743_grid.jsonl.zst</p>

      {error && <p role="alert">{error}</p>}
      {isLoading && events.length === 0 && <p role="status">Loading events…</p>}
      {!isLoading && !error && events.length === 0 && <p>No events found.</p>}

      {events.map((event, index) => (
        <pre key={index}>{JSON.stringify(event, null, 2)}</pre>
      ))}

      {hasMore && (
        <button type="button" onClick={() => void loadBatch(nextOffset, true)} disabled={isLoading}>
          {isLoading ? 'Loading…' : 'Load more'}
        </button>
      )}
    </main>
  )
}
