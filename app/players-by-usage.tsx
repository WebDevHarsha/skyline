'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'

type Tournament = { id: string; name: string }
type Player = { id: string; name: string }
type Usage = 'operator' | 'fade'
type ApiFailure = { error?: string; code?: string }
type PlayerResponse = {
  players?: Player[]
  seriesAnalyzed?: number
  seriesSkipped?: number
  truncated?: boolean
} & ApiFailure

export default function PlayersByUsage({ usage }: { usage: Usage }) {
  const title = usage === 'operator' ? 'Operator players in VCT' : 'Fade players in VCT'
  const [tournaments, setTournaments] = useState<Tournament[]>([])
  const [selectedTournament, setSelectedTournament] = useState('')
  const [players, setPlayers] = useState<Player[]>([])
  const [seriesAnalyzed, setSeriesAnalyzed] = useState(0)
  const [seriesSkipped, setSeriesSkipped] = useState(0)
  const [truncated, setTruncated] = useState(false)
  const [isLoadingTournaments, setIsLoadingTournaments] = useState(true)
  const [isLoadingPlayers, setIsLoadingPlayers] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let isCurrent = true

    fetch('/api/tournaments', { cache: 'no-store' })
      .then(async (response) => {
        const payload = (await response.json()) as { tournaments?: Tournament[] } & ApiFailure
        if (!response.ok) throw new Error(payload.error || 'Could not load VCT tournaments.')
        return payload.tournaments ?? []
      })
      .then((items) => {
        if (!isCurrent) return
        setTournaments(items)
        setSelectedTournament(items[0]?.id ?? '')
      })
      .catch((loadError: unknown) => {
        if (isCurrent) setError(loadError instanceof Error ? loadError.message : 'Could not load VCT tournaments.')
      })
      .finally(() => {
        if (isCurrent) setIsLoadingTournaments(false)
      })

    return () => {
      isCurrent = false
    }
  }, [])

  async function loadPlayers() {
    if (!selectedTournament) return

    setIsLoadingPlayers(true)
    setError('')
    setPlayers([])

    try {
      const query = new URLSearchParams({ tournamentId: selectedTournament, usage })
      const response = await fetch(`/api/players?${query}`, { cache: 'no-store' })
      const payload = (await response.json()) as PlayerResponse
      if (!response.ok) throw new Error(payload.error || 'Could not load player data.')

      setPlayers(payload.players ?? [])
      setSeriesAnalyzed(payload.seriesAnalyzed ?? 0)
      setSeriesSkipped(payload.seriesSkipped ?? 0)
      setTruncated(payload.truncated ?? false)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load player data.')
    } finally {
      setIsLoadingPlayers(false)
    }
  }

  return (
    <main>
      <p><Link href="/">Home</Link></p>
      <h1>{title}</h1>
      <p>Select a VCT tournament, then load its player data from GRID.</p>

      <label htmlFor="tournament">VCT tournament: </label>
      <select
        id="tournament"
        value={selectedTournament}
        onChange={(event) => setSelectedTournament(event.target.value)}
        disabled={isLoadingTournaments || tournaments.length === 0}
      >
        <option value="">{isLoadingTournaments ? 'Loading tournaments…' : 'No VCT tournaments found'}</option>
        {tournaments.map((tournament) => (
          <option key={tournament.id} value={tournament.id}>{tournament.name}</option>
        ))}
      </select>{' '}
      <button type="button" onClick={() => void loadPlayers()} disabled={!selectedTournament || isLoadingPlayers}>
        {isLoadingPlayers ? 'Loading…' : 'Load players'}
      </button>

      {error && <p role="alert">{error}</p>}
      {isLoadingPlayers && <p role="status">Loading GRID match data…</p>}

      {seriesAnalyzed > 0 && (
        <p>Checked {seriesAnalyzed} series{seriesSkipped > 0 ? `; ${seriesSkipped} were unavailable` : ''}.</p>
      )}
      {truncated && <p>GRID returned more series than this page scans; these results may be incomplete.</p>}
      {seriesAnalyzed > 0 && players.length === 0 && <p>No matching players found in the available series.</p>}
      {players.length > 0 && (
        <ul>
          {players.map((player) => <li key={player.id}>{player.name}</li>)}
        </ul>
      )}

      {usage === 'operator' && <p>A player is listed when GRID records at least one Operator kill in the series.</p>}
      {usage === 'fade' && <p>A player is listed when GRID records Fade as their character in the series.</p>}
    </main>
  )
}