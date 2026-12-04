import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import test from 'node:test'
import { extractAscentOperatorPlayers, extractGridJsonl } from './grid.ts'

function makeZip(filename, contents) {
  const name = Buffer.from(filename)
  const input = Buffer.from(contents)
  const compressed = deflateRawSync(input)
  const localHeader = Buffer.alloc(30 + name.length)
  localHeader.writeUInt32LE(0x04034b50, 0)
  localHeader.writeUInt16LE(8, 8)
  localHeader.writeUInt32LE(compressed.length, 18)
  localHeader.writeUInt32LE(input.length, 22)
  localHeader.writeUInt16LE(name.length, 26)
  name.copy(localHeader, 30)

  const centralHeader = Buffer.alloc(46 + name.length)
  centralHeader.writeUInt32LE(0x02014b50, 0)
  centralHeader.writeUInt16LE(8, 10)
  centralHeader.writeUInt32LE(compressed.length, 20)
  centralHeader.writeUInt32LE(input.length, 24)
  centralHeader.writeUInt16LE(name.length, 28)
  centralHeader.writeUInt32LE(0, 42)
  name.copy(centralHeader, 46)

  const endRecord = Buffer.alloc(22)
  endRecord.writeUInt32LE(0x06054b50, 0)
  endRecord.writeUInt16LE(1, 8)
  endRecord.writeUInt16LE(1, 10)
  endRecord.writeUInt32LE(centralHeader.length, 12)
  endRecord.writeUInt32LE(localHeader.length + compressed.length, 16)

  return Buffer.concat([localHeader, compressed, centralHeader, endRecord])
}

test('extracts JSONL text from a deflated GRID ZIP archive', () => {
  const jsonl = '{"includesFullState":true}\n'

  assert.deepEqual(extractGridJsonl(makeZip('events.jsonl', jsonl)), [jsonl])
})

test('finds Operator users on Ascent and deduplicates repeated snapshots', () => {
  const snapshot = {
    includesFullState: true,
    seriesState: {
      games: [
        {
          id: 'ascent-game',
          map: { name: 'Ascent' },
          teams: [
            {
              name: 'Cloud9',
              players: [
                { id: 'player-1', name: 'Player One', inventory: { items: [{ id: 'weapon_operator' }] } },
                { id: 'player-2', name: 'Player Two', inventory: { items: [{ name: 'Vandal' }] } },
              ],
            },
          ],
        },
      ],
    },
  }

  const result = extractAscentOperatorPlayers([{ events: [snapshot, snapshot] }], 'series-1')

  assert.equal(result.ascentMaps, 1)
  assert.deepEqual(result.players, [
    { id: 'player-1', name: 'Player One', teams: ['Cloud9'], maps: 1, matches: 1 },
  ])
})

test('ignores non-Ascent maps and partial GRID states', () => {
  const state = {
    includesFullState: true,
    seriesState: {
      games: [
        {
          id: 'bind-game',
          map: { name: 'Bind' },
          teams: [{ name: 'Team', players: [{ id: 'p1', name: 'Player', inventory: { items: [{ name: 'Operator' }] } }] }],
        },
      ],
    },
  }

  const result = extractAscentOperatorPlayers(
    [{ events: [state, { ...state, includesFullState: false, seriesState: { games: [{ map: { name: 'Ascent' } }] } }] }],
    'series-2',
  )

  assert.equal(result.ascentMaps, 0)
  assert.deepEqual(result.players, [])
})

test('rejects a malformed ZIP archive', () => {
  assert.throws(() => extractGridJsonl(Buffer.from('not a zip')))
})