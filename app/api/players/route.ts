import { getGridApiKey, getTournamentPlayers, GridApiError, type PlayerUsage } from '../../../lib/grid-players'

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams
  const tournamentId = searchParams.get('tournamentId')
  const usage = searchParams.get('usage')

  if (!tournamentId || !/^\d+$/.test(tournamentId)) {
    return Response.json({ error: 'Choose a valid VCT tournament.', code: 'invalid_tournament' }, { status: 400 })
  }

  if (usage !== 'operator' && usage !== 'fade') {
    return Response.json({ error: 'Usage must be operator or fade.', code: 'invalid_usage' }, { status: 400 })
  }

  try {
    const players = await getTournamentPlayers(tournamentId, usage as PlayerUsage, getGridApiKey())
    return Response.json(players, { headers: { 'cache-control': 'private, max-age=300' } })
  } catch (error) {
    if (error instanceof GridApiError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status })
    }

    return Response.json(
      { error: 'GRID player data could not be loaded. Check access and try again.', code: 'players_unavailable' },
      { status: 502 },
    )
  }
}