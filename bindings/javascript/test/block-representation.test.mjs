import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const packageRoot = join(__dirname, '..')
const wasmDir = join(packageRoot, 'wasm')
const testData = join(packageRoot, '../../test/test-data')

const convert = async file => {
  const libredwg = await LibreDwg.create(wasmDir)
  const ptr = libredwg.dwg_read_data(
    readFileSync(join(testData, file)),
    Dwg_File_Type.DWG
  )
  assert.ok(ptr)
  try {
    return libredwg.convertEx(ptr).database
  } finally {
    libredwg.dwg_free(ptr)
  }
}

/** For each object, the block its INSERT draws and the original block. */
const blockPairs = database => {
  const { DICTIONARY, BLOCKREPRESENTATION } = database.objects
  const blocks = database.tables.BLOCK_RECORD.entries
  const inserts = blocks
    .flatMap(block => block.entities)
    .filter(entity => entity.type === 'INSERT')
  return BLOCKREPRESENTATION.map(data => {
    // INSERT -> extension dictionary -> AcDbBlockRepresentation -> AcDbRepData
    const dict = DICTIONARY.find(item => item.handle === data.ownerHandle)
    assert.equal(dict?.entries.AcDbRepData, data.handle)
    const xdict = DICTIONARY.find(item => item.handle === dict.ownerHandle)
    assert.equal(xdict?.entries.AcDbBlockRepresentation, dict.handle)
    const insert = inserts.find(item => item.handle === xdict.ownerHandle)
    return {
      drawn: blocks.find(item => item.name === insert?.name),
      original: blocks.find(item => item.handle === data.blockHandle)
    }
  })
}

test('exports the original blocks of changed dynamic blocks', async () => {
  const database = await convert('2018/Dynblocks.dwg')
  assert.deepEqual(database.objects.BLOCKREPRESENTATION[0], {
    handle: 'BFD3',
    ownerHandle: 'BFD2',
    flag: 1,
    blockHandle: '9931'
  })
  // Dynblocks.dxf has the same pairs in the AcDbBlockRepBTag xdata of the
  // anonymous blocks.
  assert.deepEqual(
    blockPairs(database).map(pair => [pair.drawn?.handle, pair.original?.handle]),
    [
      ['9D5E', '9931'],
      ['AC8C', '9931'],
      ['B6AC', 'B45B'],
      ['B9E8', 'B8F7'],
      ['BAFC', 'BAC4'],
      ['BB72', 'BB0C'],
      ['BBDC', 'BBC1']
    ]
  )
})

test('exports the original blocks from an R2013 drawing', async () => {
  const pairs = blockPairs(await convert('2013/gh44-error.dwg'))
  assert.equal(pairs.length, 14)
  for (const { drawn, original } of pairs) {
    assert.match(drawn?.name, /^\*U\d+$/)
    assert.match(original?.name, /^[^*]/)
  }
})

test('exports an empty list without changed dynamic blocks', async () => {
  const database = await convert('example_2018.dwg')
  assert.deepEqual(database.objects.BLOCKREPRESENTATION, [])
})
