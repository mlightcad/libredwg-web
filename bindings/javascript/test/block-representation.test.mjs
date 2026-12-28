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
    file.endsWith('.dxf') ? Dwg_File_Type.DXF : Dwg_File_Type.DWG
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

/** Read ACDB_BLOCKREPRESENTATION_DATA directly from an ASCII DXF file. */
const dxfRepresentations = content => {
  const lines = Buffer.from(content).toString('latin1').split(/\r?\n/)
  const objects = []
  let current = null
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim())
    const value = lines[i + 1].trim()
    if (code === 0) {
      if (current) objects.push(current)
      current =
        value === 'ACDB_BLOCKREPRESENTATION_DATA'
          ? { handle: '', ownerHandle: '', flag: 0, blockHandle: '' }
          : null
      continue
    }
    if (!current) continue
    if (code === 5) current.handle = value
    else if (code === 330) current.ownerHandle = value
    else if (code === 70) current.flag = Number(value)
    else if (code === 340) current.blockHandle = value
  }
  if (current) objects.push(current)
  return objects
}

test('exports the same dynamic block links from AutoCAD DWG and DXF', async () => {
  const source = readFileSync(join(testData, '2018/Dynblocks.dxf'))
  const expected = dxfRepresentations(source)
  assert.equal(expected.length, 7)
  const dwg = await convert('2018/Dynblocks.dwg')
  const dxf = await convert('2018/Dynblocks.dxf')
  assert.deepEqual(dwg.objects.BLOCKREPRESENTATION, expected)
  assert.deepEqual(dxf.objects.BLOCKREPRESENTATION, expected)
  assert.deepEqual(
    blockPairs(dxf).map(pair => [pair.drawn?.handle, pair.original?.handle]),
    blockPairs(dwg).map(pair => [pair.drawn?.handle, pair.original?.handle])
  )
})

test('writes dynamic block links to DXF as AutoCAD does', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const output = libredwg.dwg_write_dxf(
    readFileSync(join(testData, '2018/Dynblocks.dwg'))
  )
  assert.ok(output)
  assert.deepEqual(
    dxfRepresentations(output),
    dxfRepresentations(readFileSync(join(testData, '2018/Dynblocks.dxf')))
  )
})
