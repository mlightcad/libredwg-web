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
  const { tables, entities } = await convert('r2.6/dim.dwg')
  assert.deepEqual(
    tables.BLOCK_RECORD.entries.map(block => block.name),
    ['*MODEL_SPACE', '*D0', '*D1', '*D2', '*D3', '*D4']
  )
  assert.deepEqual(
    entities.filter(entity => entity.type === 'DIMENSION').map(e => e.name),
    ['*D0', '*D1', '*D2', '*D3', '*D4']
  )
})

test('pre-R13 drawings name anonymous blocks and references as AutoCAD DXF does', async () => {
  const files = [
    'r2.6/dim',
    'r2.6/entities',
    'r2.10/entities',
    'r9/entities',
    'r10/entities',
    'r11/entities-2d',
    'r11/entities-3d'
  ]
  const libredwg = await LibreDwg.create(wasmDir)
  const references = db =>
    db.entities
      .filter(entity => entity.type === 'INSERT' || entity.type === 'DIMENSION')
      .map(entity => entity.name)

  for (const file of files) {
    const dwg = await convert(file + '.dwg')
    const data = libredwg.dwg_read_data(
      readFileSync(join(testData, file + '.dxf')),
      Dwg_File_Type.DXF
    )
    const dxf = libredwg.convertEx(data).database
    libredwg.dwg_free(data)

    const anonymous = db =>
      db.tables.BLOCK_RECORD.entries
        .map(block => block.name)
        .filter(name => /^\*[A-Z]\d*$/i.test(name))
    assert.deepEqual(anonymous(dwg), anonymous(dxf), file)
    assert.deepEqual(references(dwg), references(dxf), file)
  }
})

test('legacy anonymous blocks without linked BLOCK entities use their table index', async () => {
  const db = await convert('r11/ACEB10.dwg')
  const blocks = db.tables.BLOCK_RECORD.entries.filter(block =>
    /^\*D\d+$/.test(block.name)
  )
  // Names stored in the BLOCK entities of this drawing.
  assert.deepEqual(
    blocks.map(block => block.name),
    [0, 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13, 14, 15, 16].map(n => `*D${n}`)
  )
  const names = new Set(db.tables.BLOCK_RECORD.entries.map(block => block.name))
  const dimensions = db.entities.filter(entity => entity.type === 'DIMENSION')
  assert.ok(dimensions.length > 0)
  for (const dimension of dimensions) {
    assert.ok(names.has(dimension.name), `DIMENSION ${dimension.handle}`)
  }
})

test('duplicate anonymous names stored in a DWG keep their referenced blocks', async () => {
  const original = await convert('example_r13.dwg')
  let bits = [...readFileSync(join(testData, 'example_r13.dwg'))]
    .map(byte => byte.toString(2).padStart(8, '0'))
    .join('')
  const toBits = text =>
    [...text].map(c => c.charCodeAt(0).toString(2).padStart(8, '0')).join('')
  for (const [from, to] of [
    ['*X16', '*X15'],
    ['*D8', '*D7']
  ]) {
    assert.ok(bits.includes(toBits(from)))
    bits = bits.replaceAll(toBits(from), toBits(to))
  }
  const bytes = Uint8Array.from(bits.match(/.{8}/g), b => parseInt(b, 2))
  const libredwg = await LibreDwg.create(wasmDir)
  const data = libredwg.dwg_read_data(bytes, Dwg_File_Type.DWG)
  const repeated = libredwg.convertEx(data).database
  libredwg.dwg_free(data)

  assert.deepEqual(drawnBlocks(repeated), drawnBlocks(original))
  const nameOf = handle =>
    repeated.tables.BLOCK_RECORD.entries.find(b => b.handle === handle).name
  // *X15 is the highest anonymous number left in the modified drawing.
  assert.deepEqual(['B40', '1113', '431', '43C'].map(nameOf), [
    '*X15',
    '*X17',
    '*D7',
    '*D16'
  ])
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
    ['*X15', '*X18', '*D7', '*D16', '*D17']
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

test('the new number follows the highest one of all anonymous blocks', () => {
  assert.deepEqual(
    rename(['*U7', '*U7', '*D40', '*U9', '*U7', '*D', '*D', '*Paper_Space99']),
    ['*U7', '*U41', '*D40', '*U9', '*U42', '*D', '*D43', '*Paper_Space99']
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
