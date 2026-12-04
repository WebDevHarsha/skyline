import { getGridApiKey, getValorantTournaments, GridApiError } from '../../../lib/grid'

export async function GET() {
  try {
    const tournaments = await getValorantTournaments(getGridApiKey())
    return Response.json({ tournaments }, { headers: { 'cache-control': 'private, max-age=300' } })
  } catch (error) {
    if (error instanceof GridApiError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status })
    }

    return Response.json(
      { error: 'Unable to load tournaments from GRID. Try again shortly.', code: 'tournaments_unavailable' },
      { status: 502 },
    )
  }
}