import assert from 'node:assert/strict'
import test from 'node:test'
import { extractUsagePlayers } from './grid-players.ts'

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