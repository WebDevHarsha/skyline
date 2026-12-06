import { getGridApiKey, getVctTournaments, GridApiError } from '../../../lib/grid-players'

export async function GET() {
  try {
    const tournaments = await getVctTournaments(getGridApiKey())
    return Response.json({ tournaments }, { headers: { 'cache-control': 'private, max-age=300' } })
  } catch (error) {
    if (error instanceof GridApiError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status })
    }

    return Response.json(
      { error: 'Unable to load VCT tournaments from GRID. Try again shortly.', code: 'tournaments_unavailable' },
      { status: 502 },
    )
  }
}