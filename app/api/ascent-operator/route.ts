import { analyzeTournament, getGridApiKey, GridApiError } from '../../../lib/grid'

export async function GET(request: Request) {
  const tournamentId = new URL(request.url).searchParams.get('tournamentId')

  if (!tournamentId || !/^\d+$/.test(tournamentId)) {
    return Response.json(
      { error: 'Choose a valid GRID tournament before analyzing it.', code: 'invalid_tournament' },
      { status: 400 },
    )
  }

  try {
    const analysis = await analyzeTournament(tournamentId, getGridApiKey())
    return Response.json(analysis, { headers: { 'cache-control': 'private, max-age=300' } })
  } catch (error) {
    if (error instanceof GridApiError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status })
    }

    return Response.json(
      { error: 'GRID data could not be analyzed. Check access and try again.', code: 'analysis_failed' },
      { status: 502 },
    )
  }
}