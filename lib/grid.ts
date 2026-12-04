import { inflateRawSync } from 'node:zlib'

const CENTRAL_DATA_URL = 'https://api-op.grid.gg/central-data/graphql'
const FILE_DOWNLOAD_URL = 'https://api.grid.gg/file-download'
const MAX_SERIES = 300
const MAX_PAGES = 20
const MAX_UNCOMPRESSED_FILE_SIZE = 128 * 1024 * 1024

export type GridTournament = {
  id: string
  name: string
}

export type OperatorPlayer = {
  id: string
  name: string
  teams: string[]
  maps: number
  matches: number
}

export type TournamentAnalysis = {
  tournamentId: string
  seriesAnalyzed: number
  ascentMaps: number
  players: OperatorPlayer[]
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
    throw new GridApiError(
      'GRID_API_KEY is not set. Add it to .env.local and restart the app.',
      503,
      'missing_api_key',
    )
  }

  return apiKey
}

async function graphQLRequest<T>(url: string, apiKey: string, query: string) {
  let response: Response

  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify({ query }),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new GridApiError('Could not reach GRID. Try again in a moment.', 502, 'grid_unavailable')
  }

  if (response.status === 401 || response.status === 403) {
    throw new GridApiError(
      'GRID rejected the API key or this key does not have access to the requested data.',
      502,
      'grid_access_denied',
    )
  }

  if (!response.ok) {
    throw new GridApiError(`GRID returned an error (${response.status}).`, 502, 'grid_request_failed')
  }

  const payload = (await response.json().catch(() => null)) as {
    data?: T
    errors?: unknown[]
  } | null

  if (!payload?.data || payload.errors?.length) {
    throw new GridApiError(
      'GRID could not complete this query. Check the API key permissions and try again.',
      502,
      'grid_query_failed',
    )
  }

  return payload.data
}

export async function getValorantTournaments(apiKey: string): Promise<GridTournament[]> {
  const titleData = await graphQLRequest<{ titles: { id: string; name: string }[] }>(
    CENTRAL_DATA_URL,
    apiKey,
    'query Titles { titles { id name } }',
  )
  const valorant = titleData.titles.find((title) => title.name.toLowerCase().includes('valorant'))

  if (!valorant) {
    throw new GridApiError('GRID did not return a VALORANT title for this API key.', 502, 'title_unavailable')
  }

  const tournamentData = await graphQLRequest<{
    tournaments: {
      edges: { node: { id: string; name: string } }[]
    }
  }>(
    CENTRAL_DATA_URL,
    apiKey,
    `query Tournaments { tournaments(filter: { title: { id: { in: [${JSON.stringify(String(valorant.id))}] } } }) { edges { node { id name } } } }`,
  )

  const seen = new Set<string>()

  return tournamentData.tournaments.edges
    .map(({ node }) => ({ id: String(node.id), name: node.name }))
    .filter((tournament) => {
      if (seen.has(tournament.id)) return false
      seen.add(tournament.id)
      return true
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

type SeriesInfo = {
  id: string
}

type SeriesPage = {
  allSeries: {
    edges: { node: { id: string } }[]
    pageInfo: { endCursor: string | null; hasNextPage: boolean }
  }
}

async function getTournamentSeries(tournamentId: string, apiKey: string) {
  const series: SeriesInfo[] = []
  const seenCursors = new Set<string>()
  let cursor: string | null = null
  let hasNextPage = true
  let pages = 0

  while (hasNextPage && pages < MAX_PAGES && series.length < MAX_SERIES) {
    const afterArgument: string = cursor ? `after: ${JSON.stringify(cursor)}` : ''
    const query: string = `query AllSeries { allSeries(${afterArgument} filter: { tournament: { id: { in: [${JSON.stringify(tournamentId)}] }, includeChildren: { equals: true } } } orderBy: StartTimeScheduled) { edges { node { id } } pageInfo { endCursor hasNextPage } } }`
    const data: SeriesPage = await graphQLRequest<SeriesPage>(CENTRAL_DATA_URL, apiKey, query)

    series.push(...data.allSeries.edges.map((edge: { node: { id: string } }) => ({ id: String(edge.node.id) })))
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

function includesOperator(value: unknown, depth = 0): boolean {
  if (depth > 8 || value == null) return false
  if (typeof value === 'string') return /operator/i.test(value)
  if (Array.isArray(value)) return value.some((entry) => includesOperator(entry, depth + 1))
  if (isRecord(value)) return Object.values(value).some((entry) => includesOperator(entry, depth + 1))
  return false
}

export function extractAscentOperatorPlayers(transactions: unknown[], seriesId: string) {
  const players = new Map<string, { id: string; name: string; teams: Set<string>; maps: Set<string> }>()
  const ascentMaps = new Set<string>()

  for (const transaction of transactions) {
    if (!isRecord(transaction) || !Array.isArray(transaction.events)) continue

    for (const event of transaction.events) {
      if (!isRecord(event) || event.includesFullState !== true) continue

      const seriesState = isRecord(event.seriesState) ? event.seriesState : null
      const games = Array.isArray(seriesState?.games) ? seriesState.games : []

      for (const gameValue of games) {
        if (!isRecord(gameValue)) continue

        const map = isRecord(gameValue.map) ? gameValue.map : null
        const mapName = getString(map?.name ?? gameValue.mapName)
        if (!/\bascent\b/i.test(mapName)) continue

        const gameId = getString(gameValue.id) || mapName.toLowerCase()
        const mapKey = `${seriesId}:${gameId}`
        ascentMaps.add(mapKey)

        const teams = Array.isArray(gameValue.teams) ? gameValue.teams : []

        for (const teamValue of teams) {
          if (!isRecord(teamValue)) continue

          const teamName = getString(teamValue.name)
          const teamPlayers = Array.isArray(teamValue.players) ? teamValue.players : []

          for (const playerValue of teamPlayers) {
            if (!isRecord(playerValue)) continue

            const inventory = playerValue.inventory ?? playerValue.items ?? playerValue.weapons ?? playerValue.loadout
            if (!includesOperator(inventory)) continue

            const name = getString(playerValue.name)
            if (!name) continue

            const id = getString(playerValue.id) || name.toLowerCase()
            const existing = players.get(id) ?? {
              id,
              name,
              teams: new Set<string>(),
              maps: new Set<string>(),
            }

            if (teamName) existing.teams.add(teamName)
            existing.maps.add(mapKey)
            players.set(id, existing)
          }
        }
      }
    }
  }

  return {
    ascentMaps: ascentMaps.size,
    players: [...players.values()].map((player) => ({
      id: player.id,
      name: player.name,
      teams: [...player.teams].sort((a, b) => a.localeCompare(b)),
      maps: player.maps.size,
      matches: new Set([...player.maps].map((mapKey) => mapKey.split(':')[0])).size,
    })),
  }
}

function extractJsonlFiles(archive: Buffer) {
  if (archive.length < 4) throw new Error('The GRID event file is empty.')
  if (archive.toString('utf8', 0, 1) === '{') return [archive.toString('utf8')]
  if (archive.readUInt32LE(0) !== 0x04034b50) throw new Error('GRID returned an unsupported event archive.')

  let endOfDirectory = -1
  const searchStart = Math.max(0, archive.length - 22 - 0xffff)

  for (let offset = archive.length - 22; offset >= searchStart; offset -= 1) {
    if (archive.readUInt32LE(offset) === 0x06054b50) {
      endOfDirectory = offset
      break
    }
  }

  if (endOfDirectory < 0) throw new Error('GRID returned an incomplete ZIP archive.')

  const entryCount = archive.readUInt16LE(endOfDirectory + 10)
  let entryOffset = archive.readUInt32LE(endOfDirectory + 16)
  const files: string[] = []

  for (let index = 0; index < entryCount; index += 1) {
    if (archive.readUInt32LE(entryOffset) !== 0x02014b50) break

    const compressionMethod = archive.readUInt16LE(entryOffset + 10)
    const compressedSize = archive.readUInt32LE(entryOffset + 20)
    const filenameLength = archive.readUInt16LE(entryOffset + 28)
    const extraLength = archive.readUInt16LE(entryOffset + 30)
    const commentLength = archive.readUInt16LE(entryOffset + 32)
    const localHeaderOffset = archive.readUInt32LE(entryOffset + 42)
    const filename = archive.toString('utf8', entryOffset + 46, entryOffset + 46 + filenameLength)

    if (/\.jsonl$/i.test(filename)) {
      const localFilenameLength = archive.readUInt16LE(localHeaderOffset + 26)
      const localExtraLength = archive.readUInt16LE(localHeaderOffset + 28)
      const dataOffset = localHeaderOffset + 30 + localFilenameLength + localExtraLength
      const compressed = archive.subarray(dataOffset, dataOffset + compressedSize)
      let contents: Buffer

      if (compressionMethod === 0) {
        contents = compressed
      } else if (compressionMethod === 8) {
        contents = inflateRawSync(compressed, { maxOutputLength: MAX_UNCOMPRESSED_FILE_SIZE })
      } else {
        throw new Error('GRID returned an unsupported compression format.')
      }

      files.push(contents.toString('utf8'))
    }

    entryOffset += 46 + filenameLength + extraLength + commentLength
  }

  if (files.length === 0) throw new Error('GRID returned an archive without a JSONL event file.')
  return files
}

function parseEventTransactions(files: string[]) {
  const transactions: unknown[] = []

  for (const file of files) {
    for (const line of file.split(/\r?\n/)) {
      if (!line.trim()) continue

      try {
        transactions.push(JSON.parse(line))
      } catch {
        continue
      }
    }
  }

  return transactions
}

async function getSeriesOperatorUses(seriesId: string, apiKey: string) {
  const listResponse = await fetch(`${FILE_DOWNLOAD_URL}/list/${encodeURIComponent(seriesId)}`, {
    headers: { 'x-api-key': apiKey },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })

  if (listResponse.status === 401 || listResponse.status === 403) {
    throw new GridApiError(
      'This GRID API key cannot access event-file downloads. Check its GRID data permissions.',
      502,
      'file_download_access_denied',
    )
  }

  if (!listResponse.ok) throw new Error(`GRID file list returned ${listResponse.status}.`)

  const fileList = (await listResponse.json().catch(() => null)) as {
    files?: { id?: string; status?: string; fullURL?: string }[]
  } | null
  const eventsFile = fileList?.files?.find((file) => file.id === 'events-grid')

  if (!eventsFile || eventsFile.status !== 'ready' || !eventsFile.fullURL) return null

  let downloadUrl: URL

  try {
    downloadUrl = new URL(eventsFile.fullURL)
  } catch {
    throw new Error('GRID returned an invalid event-file URL.')
  }

  if (
    downloadUrl.protocol !== 'https:' ||
    downloadUrl.hostname !== 'api.grid.gg' ||
    !downloadUrl.pathname.startsWith('/file-download/events/grid/series/')
  ) {
    throw new Error('GRID returned an unexpected event-file URL.')
  }

  const fileResponse = await fetch(downloadUrl, {
    headers: { 'x-api-key': apiKey },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  })

  if (fileResponse.status === 401 || fileResponse.status === 403) {
    throw new GridApiError(
      'This GRID API key cannot download VALORANT event files. Check its GRID data permissions.',
      502,
      'file_download_access_denied',
    )
  }

  if (!fileResponse.ok) throw new Error(`GRID event download returned ${fileResponse.status}.`)

  const archive = Buffer.from(await fileResponse.arrayBuffer())
  const transactions = parseEventTransactions(extractJsonlFiles(archive))

  return extractAscentOperatorPlayers(transactions, seriesId)
}

export async function analyzeTournament(tournamentId: string, apiKey: string): Promise<TournamentAnalysis> {
  const { series, truncated } = await getTournamentSeries(tournamentId, apiKey)
  const players = new Map<string, { id: string; name: string; teams: Set<string>; maps: Set<string>; matches: Set<string> }>()
  const ascentMapIds = new Set<string>()
  let seriesAnalyzed = 0
  let nextSeriesIndex = 0
  let accessError: GridApiError | null = null

  async function processNextSeries() {
    while (nextSeriesIndex < series.length && !accessError) {
      const seriesInfo = series[nextSeriesIndex]
      nextSeriesIndex += 1

      try {
        const analysis = await getSeriesOperatorUses(seriesInfo.id, apiKey)
        if (!analysis) continue

        seriesAnalyzed += 1
        for (const player of analysis.players) {
          const existing = players.get(player.id) ?? {
            id: player.id,
            name: player.name,
            teams: new Set<string>(),
            maps: new Set<string>(),
            matches: new Set<string>(),
          }

          player.teams.forEach((team) => existing.teams.add(team))
          existing.matches.add(seriesInfo.id)

          for (let mapIndex = 0; mapIndex < player.maps; mapIndex += 1) {
            existing.maps.add(`${seriesInfo.id}:${player.id}:${mapIndex}`)
          }

          players.set(player.id, existing)
        }

        for (let mapIndex = 0; mapIndex < analysis.ascentMaps; mapIndex += 1) {
          ascentMapIds.add(`${seriesInfo.id}:${mapIndex}`)
        }
      } catch (error) {
        if (error instanceof GridApiError && error.code === 'file_download_access_denied') {
          accessError = error
        }
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(4, series.length) }, () => processNextSeries()))

  if (accessError) throw accessError

  return {
    tournamentId,
    seriesAnalyzed,
    ascentMaps: ascentMapIds.size,
    players: [...players.values()]
      .map((player) => ({
        id: player.id,
        name: player.name,
        teams: [...player.teams].sort((a, b) => a.localeCompare(b)),
        maps: player.maps.size,
        matches: player.matches.size,
      }))
      .sort((a, b) => b.maps - a.maps || a.name.localeCompare(b.name)),
    truncated,
  }
}

export function extractGridJsonl(archive: Buffer) {
  return extractJsonlFiles(archive)
}