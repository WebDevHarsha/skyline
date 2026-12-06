import assert from 'node:assert/strict'
import test from 'node:test'
import { extractUsagePlayers, getVctTournaments } from './grid-players.ts'

test('paginates VALORANT tournaments to find VCT events beyond the first page', async () => {
  const originalFetch = globalThis.fetch
  let requestCount = 0

  globalThis.fetch = async (_url, init) => {
    requestCount += 1
    if (requestCount === 1) {
      return Response.json({ data: { titles: [{ id: 'valorant', name: 'VALORANT' }] } })
    }

    const query = JSON.parse(init.body).query
    assert.match(query, /tournaments\(first: 50/)
    if (query.includes('contains: "VCT"')) {
      const firstPage = !query.includes('after:')
      const data = firstPage
        ? {
          tournaments: {
            edges: [{ node: { id: '1', name: 'VCT 2022: EMEA Stage 1 Challengers' } }],
            pageInfo: { endCursor: 'cursor-1', hasNextPage: true },
          },
        }
        : {
          tournaments: {
            edges: [
              { node: { id: '2', name: 'VCT 2026: Americas Stage 1' } },
            ],
            pageInfo: { endCursor: 'cursor-2', hasNextPage: false },
          },
        }
      return Response.json({ data })
    }

    const tournamentName = query.includes('contains: "Valorant Champions"')
      ? 'Valorant Champions 2026'
      : 'Valorant Masters 2026'
    return Response.json({
      data: {
        tournaments: {
          edges: [{ node: { id: `other-${tournamentName}`, name: tournamentName } }],
          pageInfo: { endCursor: null, hasNextPage: false },
        },
      },
    })
  }

  try {
    assert.deepEqual(await getVctTournaments('test-key'), [
      { id: 'other-Valorant Champions 2026', name: 'Valorant Champions 2026' },
      { id: 'other-Valorant Masters 2026', name: 'Valorant Masters 2026' },
      { id: '1', name: 'VCT 2022: EMEA Stage 1 Challengers' },
      { id: '2', name: 'VCT 2026: Americas Stage 1' },
    ])
    assert.equal(requestCount, 5)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('finds and deduplicates players with Operator kills in series state', () => {
  const state = {
    games: [
      {
        teams: [
          {
            players: [
              { id: 'player-1', name: 'Player One', weaponKills: [{ weaponName: 'operator', count: 1 }] },
              { id: 'player-2', name: 'Player Two', weaponKills: [{ weaponName: 'vandal', count: 3 }] },
              { id: 'player-3', name: 'Player Three', weaponKills: [{ weaponName: 'Operator', count: 0 }] },
            ],
          },
        ],
      },
    ],
  }

  assert.deepEqual(
    extractUsagePlayers([state, state], 'operator'),
    [{ id: 'player-1', name: 'Player One' }],
  )
})

test('finds Fade from character metadata and ignores unrelated player names', () => {
  const state = {
    games: [
      {
        teams: [
          {
            players: [
              { id: 'player-1', name: 'FadeMain', character: { name: 'Fade' } },
              { id: 'player-2', name: 'Fade', character: { name: 'Jett' } },
            ],
          },
        ],
      },
    ],
  }

  assert.deepEqual(extractUsagePlayers([state], 'fade'), [{ id: 'player-1', name: 'FadeMain' }])
})

test('ignores malformed states and player records without names', () => {
  const state = {
    games: [{
      teams: [{
        players: [{ id: 'player-1', weaponKills: [{ weaponName: 'Operator', count: 1 }] }],
      }],
    }],
  }

  assert.deepEqual(extractUsagePlayers([state, null, { games: 'invalid' }], 'operator'), [])
})