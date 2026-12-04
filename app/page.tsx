'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

type Tournament = { id: string; name: string }
type Player = { id: string; name: string; teams: string[]; maps: number; matches: number }
type Analysis = {
  tournamentId: string
  seriesAnalyzed: number
  ascentMaps: number
  players: Player[]
  truncated: boolean
}
type ApiFailure = { error?: string; code?: string }

export default function Page() {
  const [tournaments, setTournaments] = useState<Tournament[]>([])
  const [selectedTournament, setSelectedTournament] = useState('')
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [search, setSearch] = useState('')
  const [isLoadingTournaments, setIsLoadingTournaments] = useState(true)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [error, setError] = useState<ApiFailure | null>(null)

  const loadTournaments = useCallback(async () => {
    try {
      const response = await fetch('/api/tournaments', { cache: 'no-store' })
      const payload = (await response.json()) as { tournaments?: Tournament[] } & ApiFailure

      if (!response.ok) {
        setError({ code: payload.code, error: payload.error || 'Could not load tournaments.' })
        return
      }

      setTournaments(payload.tournaments ?? [])
    } catch (loadError) {
      setError({
        code: 'tournaments_unavailable',
        error: loadError instanceof Error ? loadError.message : 'Could not load tournaments.',
      })
    } finally {
      setIsLoadingTournaments(false)
    }
  }, [])

  useEffect(() => {
    let isCurrent = true

    fetch('/api/tournaments', { cache: 'no-store' })
      .then(async (response) => ({
        response,
        payload: (await response.json()) as { tournaments?: Tournament[] } & ApiFailure,
      }))
      .then(({ response, payload }) => {
        if (!isCurrent) return

        if (!response.ok) {
          setError({ code: payload.code, error: payload.error || 'Could not load tournaments.' })
          return
        }

        setTournaments(payload.tournaments ?? [])
      })
      .catch((loadError: unknown) => {
        if (!isCurrent) return
        setError({
          code: 'tournaments_unavailable',
          error: loadError instanceof Error ? loadError.message : 'Could not load tournaments.',
        })
      })
      .finally(() => {
        if (isCurrent) setIsLoadingTournaments(false)
      })

    return () => {
      isCurrent = false
    }
  }, [])

  function refreshTournaments() {
    setIsLoadingTournaments(true)
    setError(null)
    void loadTournaments()
  }

  async function analyzeSelectedTournament() {
    if (!selectedTournament) return

    setIsAnalyzing(true)
    setAnalysis(null)
    setSearch('')
    setError(null)

    try {
      const response = await fetch(`/api/ascent-operator?tournamentId=${encodeURIComponent(selectedTournament)}`, {
        cache: 'no-store',
      })
      const payload = (await response.json()) as Analysis & ApiFailure

      if (!response.ok) {
        setError({ code: payload.code, error: payload.error || 'Could not analyze this tournament.' })
        return
      }

      setAnalysis(payload)
    } catch (analysisError) {
      setError({
        code: 'analysis_failed',
        error: analysisError instanceof Error ? analysisError.message : 'Could not analyze this tournament.',
      })
    } finally {
      setIsAnalyzing(false)
    }
  }

  const visiblePlayers = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return analysis?.players ?? []

    return (analysis?.players ?? []).filter((player) =>
      `${player.name} ${player.teams.join(' ')}`.toLowerCase().includes(query),
    )
  }, [analysis, search])

  const selectedTournamentName = tournaments.find((tournament) => tournament.id === selectedTournament)?.name
  const isMissingKey = error?.code === 'missing_api_key'

  return (
    <main className="page">
      <h1>VALORANT Operator usage on Ascent</h1>
      <p className="intro">Select a tournament to find players whose GRID match snapshots show an Operator in their inventory on Ascent.</p>

      <section className="controls" aria-label="Tournament controls">
        <label>
          Tournament
          <select
            value={selectedTournament}
            onChange={(event) => {
              setSelectedTournament(event.target.value)
              setAnalysis(null)
              setSearch('')
            }}
            disabled={isLoadingTournaments || tournaments.length === 0}
          >
            <option value="">{isLoadingTournaments ? 'Loading tournaments…' : 'Select a tournament'}</option>
            {tournaments.map((tournament) => (
              <option value={tournament.id} key={tournament.id}>{tournament.name}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={analyzeSelectedTournament} disabled={!selectedTournament || isAnalyzing}>
          {isAnalyzing ? 'Scanning…' : 'Analyze'}
        </button>
        <button type="button" className="secondary-button" onClick={refreshTournaments} disabled={isLoadingTournaments}>
          Refresh tournaments
        </button>
      </section>

      {error && (
        <div className="error-box" role="alert">
          <strong>{isMissingKey ? 'GRID_API_KEY is required' : 'GRID request failed'}</strong>
          <p>{error.error}</p>
          {isMissingKey && <code>Add GRID_API_KEY to .env.local, then restart the app.</code>}
        </div>
      )}

      {isAnalyzing && <p role="status">Scanning GRID event files. This may take a little while.</p>}

      {analysis && !isAnalyzing && (
        <section className="results" aria-live="polite">
          <p>
            {selectedTournamentName} — {analysis.players.length} players found, {analysis.ascentMaps} Ascent maps, {analysis.seriesAnalyzed} series scanned.
          </p>
          {analysis.truncated && <p className="warning">The tournament is large; only the first 300 series were scanned.</p>}
          {analysis.players.length > 0 && (
            <label className="search-field">
              Filter results
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Player or team name" />
            </label>
          )}
          {visiblePlayers.length > 0 ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Player</th><th>Team</th><th>Ascent maps with Operator</th><th>Series</th></tr>
                </thead>
                <tbody>
                  {visiblePlayers.map((player) => (
                    <tr key={player.id}>
                      <td>{player.name}</td>
                      <td>{player.teams.join(', ') || '—'}</td>
                      <td>{player.maps}</td>
                      <td>{player.matches}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>{search ? 'No players match that filter.' : 'No Operator users were found in this tournament.'}</p>
          )}
        </section>
      )}

      <p className="note">A player is counted when a complete GRID snapshot shows the Operator in their inventory on Ascent; this does not necessarily mean they got a kill with it.</p>
      <a href="https://docs.grid.gg/public/documentation" target="_blank" rel="noreferrer">GRID documentation</a>
    </main>
  )
}
