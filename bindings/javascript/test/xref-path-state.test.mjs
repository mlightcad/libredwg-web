import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const wasmDir = join(__dirname, '..', 'wasm')
const testData = join(__dirname, '..', '..', '..', 'test', 'test-data')

const BLOCK_HEADER = 49

/**
 * Reads the block records of a drawing. `fields` replace those of every
 * BLOCK_HEADER after reading: test-data has no unloaded xref and no overlay.
 */
async function readBlocks(content, type, fields = {}) {
  const libredwg = await LibreDwg.create(wasmDir)
  const getData = libredwg.dwg_dynapi_entity_data
  libredwg.dwg_dynapi_entity_data = (ptr, field) => {
    const object = ptr && libredwg.dwg_obj_generic_to_object(ptr)
    return field in fields &&
      object &&
      libredwg.dwg_object_get_fixedtype(object) === BLOCK_HEADER
      ? fields[field]
      : getData.call(libredwg, ptr, field)
  }
  const data = libredwg.dwg_read_data(content, type)
  const { database } = libredwg.convertEx(data)
  libredwg.dwg_free(data)
  return database.tables.BLOCK_RECORD.entries
}

const readDwg = (file, fields) =>
  readBlocks(readFileSync(join(testData, file)), Dwg_File_Type.DWG, fields)

const isXref = block => (block.flags & (4 | 8)) !== 0

test('xrefs of a DWG have their path', async () => {
  const blocks = await readDwg('2013/gh44-error.dwg')
  assert.equal(blocks.filter(isXref).length, 2)
  for (const block of blocks) {
    if (isXref(block)) assert.ok(block.xrefPath.endsWith(`\\${block.name}.dwg`))
    else assert.equal(block.xrefPath, undefined)
    assert.equal(block.isUnloaded, undefined)
  }
})

test('the text of an ordinary block is not a path', async () => {
  // Group 1 of "Bed - Queen" is BED_QUEENSIZE.
  const blocks = await readDwg('2018/Dynblocks.dwg')
  assert.ok(blocks.some(block => block.name === 'Bed - Queen'))
  assert.ok(blocks.every(block => block.xrefPath === undefined))
})

test('only xrefs are reported as unloaded', async () => {
  // Drawings can have the bit in layouts and ordinary blocks too.
  const blocks = await readDwg('2013/gh44-error.dwg', { xref_loaded: 1 })
  for (const block of blocks) {
    assert.equal(block.isUnloaded, isXref(block) ? true : undefined)
  }
})

test('overlays have a path and a state', async () => {
  const fields = { flag: 8, xref_pname: '..\\PLAN.dwg', xref_loaded: 1 }
  const [block] = await readDwg('2000/Line.dwg', fields)
  assert.equal(block.xrefPath, '..\\PLAN.dwg')
  assert.equal(block.isUnloaded, true)

  const [noPath] = await readDwg('2000/Line.dwg', { ...fields, xref_pname: '' })
  assert.equal(noPath.xrefPath, undefined)
})

test('a DXF has the path of xrefs, but not the text of ordinary blocks', async () => {
  // Both blocks are in millimeters, group 70 = 4 of BLOCK_RECORD. LibreDWG
  // takes it for the xref flag, so the flags of the ordinary block have it too.
  const setBlock = (dxf, name, flags, text) => {
    const block = new RegExp(`(AcDbBlockBegin\\s+2\\s+${name}\\s+70\\s+)\\d+([^]*?\\n  1\\r?\\n)`)
    assert.match(dxf, block)
    return dxf.replace(block, (_, start, end) => `${start}${flags}${end}${text}`)
  }
  let dxf = readFileSync(join(testData, 'example_2018.dxf'), 'utf8')
  dxf = setBlock(dxf, 'bloko', 2, 'BLOKO_OLD')
  dxf = setBlock(dxf, 'CIRKLO_PUNKTOJ', 4, 'plans/CIRKLO.dwg')
  const blocks = await readBlocks(dxf, Dwg_File_Type.DXF)
  const get = name => blocks.find(block => block.name === name)
  assert.equal(get('bloko').flags & 4, 4)
  assert.equal(get('bloko').xrefPath, undefined)
  assert.equal(get('CIRKLO_PUNKTOJ').xrefPath, 'plans/CIRKLO.dwg')
  assert.equal(get('CIRKLO_PUNKTOJ').isUnloaded, undefined)
})
