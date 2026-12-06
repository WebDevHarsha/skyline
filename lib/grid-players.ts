const CENTRAL_DATA_URL = 'https://api-op.grid.gg/central-data/graphql'
const SERIES_STATE_URL = 'https://api-op.grid.gg/live-data-feed/series-state/graphql'
const MAX_SERIES = 100
const MAX_PAGES = 20
const RESULT_CACHE_TTL_MS = 5 * 60 * 1000

export type GridTournament = {
  id: string
  name: string
}

export type PlayerUsage = 'operator' | 'fade'

export type UsagePlayer = {
  id: string
  name: string
}

export type TournamentPlayers = {
  tournamentId: string
  seriesAnalyzed: number
  seriesSkipped: number
  players: UsagePlayer[]
  truncated: boolean
}

export class GridApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code: string) {
    super(message)
    this.name = 'GridApiError'
    this.status = status
    this.code = code
  }
}

export function getGridApiKey() {
  const apiKey = process.env.GRID_API_KEY?.trim()

  if (!apiKey) {
    throw new GridApiError('GRID_API_KEY is not set. Add it to .env.local and restart the app.', 503, 'missing_api_key')
  }

  return apiKey
}

async function graphQLRequest<T>(url: string, apiKey: string, query: string) {
  let response: Response

  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({ query }),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new GridApiError('Could not reach GRID. Try again in a moment.', 502, 'grid_unavailable')
  }

  if (response.status === 401 || response.status === 403) {
    throw new GridApiError('GRID rejected the API key or this key does not have access to the requested data.', 502, 'grid_access_denied')
  }

  if (!response.ok) {
    throw new GridApiError(`GRID returned an error (${response.status}).`, 502, 'grid_request_failed')
  }

  const payload = (await response.json().catch(() => null)) as { data?: T; errors?: unknown[] } | null

  if (!payload?.data || payload.errors?.length) {
    throw new GridApiError('GRID could not complete this query. Check the API key permissions and try again.', 502, 'grid_query_failed')
  }

  return payload.data
}

export async function getVctTournaments(apiKey: string): Promise<GridTournament[]> {
  const titleData = await graphQLRequest<{ titles: { id: string; name: string }[] }>(
    CENTRAL_DATA_URL,
    apiKey,
    'query Titles { titles { id name } }',
  )
  const valorant = titleData.titles.find((title) => title.name.toLowerCase().includes('valorant'))

  if (!valorant) {
    throw new GridApiError('GRID did not return a VALORANT title for this API key.', 502, 'title_unavailable')
  }

  const tournaments: { id: string; name: string }[] = []
  const seen = new Set<string>()

  for (const nameSearch of ['VCT', 'Valorant Champions', 'Valorant Masters']) {
    const seenCursors = new Set<string>()
    let cursor: string | null = null
    let hasNextPage = true

    while (hasNextPage) {
      const afterArgument: string = cursor ? `after: ${JSON.stringify(cursor)} ` : ''
      const tournamentData: {
        tournaments: {
          edges: { node: { id: string; name: string } }[]
          pageInfo: { endCursor: string | null; hasNextPage: boolean }
        }
      } = await graphQLRequest<{
        tournaments: {
          edges: { node: { id: string; name: string } }[]
          pageInfo: { endCursor: string | null; hasNextPage: boolean }
        }
      }>(
        CENTRAL_DATA_URL,
        apiKey,
        `query Tournaments { tournaments(first: 50 ${afterArgument}filter: { title: { id: { in: [${JSON.stringify(String(valorant.id))}] } } name: { contains: ${JSON.stringify(nameSearch)} } }) { edges { node { id name } } pageInfo { endCursor hasNextPage } } }`,
      )

      for (const { node } of tournamentData.tournaments.edges) {
        const id = String(node.id)
        if (!/\bvct\b|valorant champions|valorant masters/i.test(node.name) || seen.has(id)) continue
        seen.add(id)
        tournaments.push({ id, name: node.name })
      }

      cursor = tournamentData.tournaments.pageInfo.endCursor
      hasNextPage = tournamentData.tournaments.pageInfo.hasNextPage

      if (!hasNextPage) break
      if (!cursor || seenCursors.has(cursor)) {
        throw new GridApiError('GRID returned invalid tournament pagination data.', 502, 'tournament_pagination_failed')
      }
      seenCursors.add(cursor)
    }
  }

  return tournaments.sort((a, b) => a.name.localeCompare(b.name))
}

type SeriesPage = {
  allSeries: {
    edges: { node: { id: string } }[]
    pageInfo: { endCursor: string | null; hasNextPage: boolean }
  }
}

async function getTournamentSeries(tournamentId: string, apiKey: string) {
  const series: { id: string }[] = []
  const seenCursors = new Set<string>()
  let cursor: string | null = null
  let hasNextPage = true
  let pages = 0

  while (hasNextPage && pages < MAX_PAGES && series.length < MAX_SERIES) {
    const afterArgument: string = cursor ? `after: ${JSON.stringify(cursor)}` : ''
    const query: string = `query AllSeries { allSeries(${afterArgument} filter: { tournament: { id: { in: [${JSON.stringify(tournamentId)}] }, includeChildren: { equals: true } } } orderBy: StartTimeScheduled) { edges { node { id } } pageInfo { endCursor hasNextPage } } }`
    const data: SeriesPage = await graphQLRequest<SeriesPage>(CENTRAL_DATA_URL, apiKey, query)

    series.push(...data.allSeries.edges.map(({ node }) => ({ id: String(node.id) })))
    cursor = data.allSeries.pageInfo.endCursor
    hasNextPage = data.allSeries.pageInfo.hasNextPage
    pages += 1

    if (!cursor || seenCursors.has(cursor)) break
    seenCursors.add(cursor)
  }

  return { series: series.slice(0, MAX_SERIES), truncated: hasNextPage || series.length > MAX_SERIES }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getString(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

function playerMatchesUsage(player: Record<string, unknown>, usage: PlayerUsage) {
  if (usage === 'operator') {
    const weaponKills = Array.isArray(player.weaponKills) ? player.weaponKills : []
    return weaponKills.some(
      (weapon) => isRecord(weapon) && /operator/i.test(getString(weapon.weaponName)) && Number(weapon.count) > 0,
    )
  }

  return isRecord(player.character) && /fade/i.test(getString(player.character.name))
}

export function extractUsagePlayers(states: unknown[], usage: PlayerUsage) {
  const players = new Map<string, UsagePlayer>()

  for (const state of states) {
    if (!isRecord(state) || !Array.isArray(state.games)) continue

    for (const game of state.games) {
      if (!isRecord(game) || !Array.isArray(game.teams)) continue

      for (const team of game.teams) {
        if (!isRecord(team) || !Array.isArray(team.players)) continue

        for (const player of team.players) {
          if (!isRecord(player) || !playerMatchesUsage(player, usage)) continue

          const name = getString(player.name).trim()
          if (!name) continue

          const id = getString(player.id) || name.toLowerCase()
          players.set(id, { id, name })
        }
      }
    }
  }

  return [...players.values()].sort((a, b) => a.name.localeCompare(b.name))
}

async function getSeriesUsage(seriesId: string, usage: PlayerUsage, apiKey: string) {
  const query = `query SeriesState { seriesState(id: ${JSON.stringify(seriesId)}) { finished games { teams { players { id name character { name } weaponKills { weaponName count } } } } } }`
  const data = await graphQLRequest<{ seriesState: unknown }>(SERIES_STATE_URL, apiKey, query)

  if (!isRecord(data.seriesState) || data.seriesState.finished !== true) return null

  return extractUsagePlayers([data.seriesState], usage)
}

export async function getTournamentPlayers(
  tournamentId: string,
  usage: PlayerUsage,
  apiKey: string,
): Promise<TournamentPlayers> {
  const cacheKey = `${tournamentId}:${usage}`
  const cachedResult = resultCache.get(cacheKey)

  if (cachedResult && cachedResult.expiresAt > Date.now()) return cachedResult.result

  const { series, truncated } = await getTournamentSeries(tournamentId, apiKey)
  const players = new Map<string, UsagePlayer>()
  let seriesAnalyzed = 0
  let seriesSkipped = 0
  let nextSeriesIndex = 0
  let seriesError: unknown = null

  async function processNextSeries() {
    while (nextSeriesIndex < series.length && !seriesError) {
      const seriesInfo = series[nextSeriesIndex]
      nextSeriesIndex += 1

      try {
        const seriesPlayers = await getSeriesUsage(seriesInfo.id, usage, apiKey)
        if (!seriesPlayers) {
          seriesSkipped += 1
          continue
        }

        seriesAnalyzed += 1
        for (const player of seriesPlayers) players.set(player.id, player)
      } catch (error) {
        seriesError = error
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(3, series.length) }, () => processNextSeries()))

  if (seriesError) throw seriesError

  const result = {
    tournamentId,
    seriesAnalyzed,
    seriesSkipped,
    players: [...players.values()].sort((a, b) => a.name.localeCompare(b.name)),
    truncated,
  }

  if (resultCache.size >= 50) resultCache.delete(resultCache.keys().next().value as string)
  resultCache.set(cacheKey, { expiresAt: Date.now() + RESULT_CACHE_TTL_MS, result })

  return result
}

const resultCache = new Map<string, { expiresAt: number; result: TournamentPlayers }>()