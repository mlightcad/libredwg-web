import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'
import { renameRepeatedAnonymousBlocks } from '../lib/converter/utils.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const wasmDir = join(__dirname, '..', 'wasm')
const testData = join(__dirname, '..', '..', '..', 'test', 'test-data')

/** `names` maps a block name in the file to the name to read instead. */
async function convert(file, names = {}) {
  const libredwg = await LibreDwg.create(wasmDir)
  const getBlock = libredwg.dwg_entity_block_header_get_block
  libredwg.dwg_entity_block_header_get_block = ptr => {
    const block = getBlock.call(libredwg, ptr)
    return { ...block, name: names[block.name] ?? block.name }
  }
  const data = libredwg.dwg_read_data(
    readFileSync(join(testData, file)),
    Dwg_File_Type.DWG
  )
  const { database } = libredwg.convertEx(data)
  libredwg.dwg_free(data)
  return database
}

/** What each INSERT and DIMENSION draws, looked up by block name. */
function drawnBlocks(database) {
  const blocks = database.tables.BLOCK_RECORD.entries
  return database.entities
    .filter(entity => entity.type === 'INSERT' || entity.type === 'DIMENSION')
    .map(({ handle, name }) => [
      handle,
      blocks.filter(block => block.name === name).map(block => block.handle)
    ])
}

const rename = names => {
  const renamed = renameRepeatedAnonymousBlocks(new Map(names.entries()))
  return names.map((name, index) => renamed.get(index) ?? name)
}

test('repeated anonymous blocks of a R2.6 drawing get their own names', async () => {
  const { tables } = await convert('r2.6/dim.dwg')
  assert.deepEqual(
    tables.BLOCK_RECORD.entries.map(block => block.name),
    ['*MODEL_SPACE', '*D', '*D1', '*D2', '*D3', '*D4']
  )
})

test('INSERT and DIMENSION follow the block they refer to by handle', async () => {
  const original = await convert('example_r13.dwg')
  const repeated = await convert('example_r13.dwg', {
    '*X16': '*X15',
    '*D8': '*D7',
    '*D9': '*D7'
  })
  assert.deepEqual(drawnBlocks(repeated), drawnBlocks(original))

  const nameOf = handle =>
    repeated.tables.BLOCK_RECORD.entries.find(b => b.handle === handle).name
  assert.deepEqual(
    ['B40', '1113', '431', '43C', '454'].map(nameOf),
    ['*X15', '*X16', '*D7', '*D14', '*D15']
  )
})

test('repeated names of ordinary blocks are left alone', async () => {
  const names = { CIRKLO_PUNKTOJ: 'BLOKO' }
  const { tables } = await convert('example_r13.dwg', names)
  const blocks = tables.BLOCK_RECORD.entries
  assert.equal(blocks.filter(block => block.name === 'BLOKO').length, 2)
})

test('only repeated anonymous names are renamed', () => {
  const unique = ['*Model_Space', '*Paper_Space', '*Paper_Space0', 'A', '*U1', '*D1']
  assert.deepEqual(rename(unique), unique)
  const notAnonymous = ['A', 'a', '', '', undefined, undefined, '*Paper_Space', '*PAPER_SPACE']
  assert.deepEqual(rename(notAnonymous), notAnonymous)
})

test('the new number follows the highest one of the same letter', () => {
  assert.deepEqual(
    rename(['*U7', '*U7', '*D40', '*U9', '*U7', '*D', '*D']),
    ['*U7', '*U10', '*D40', '*U9', '*U11', '*D', '*D41']
  )
})

test('names are compared as consumers do, trimmed and ignoring case', () => {
  assert.deepEqual(rename(['*U7', '*u7', ' *U7 ']), ['*U7', '*U8', '*U9'])
})

test('huge numbers do not break the numbering', () => {
  const huge = '*U9007199254740993'
  assert.deepEqual(rename([huge, huge, huge]), [huge, '*U1', '*U2'])
  assert.deepEqual(
    rename(['*U4294967295', '*U4294967296', '*U4294967295']),
    ['*U4294967295', '*U4294967296', '*U4294967297']
  )
})
