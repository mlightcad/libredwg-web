import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const wasmDir = join(__dirname, '..', 'wasm')
const testData = join(__dirname, '..', '..', '..', 'test', 'test-data')

async function convert(file) {
  const libredwg = await LibreDwg.create(wasmDir)
  const ptr = libredwg.dwg_read_data(
    readFileSync(join(testData, file)),
    file.endsWith('.dxf') ? Dwg_File_Type.DXF : Dwg_File_Type.DWG
  )
  assert.ok(ptr)
  try {
    return libredwg.convert(ptr)
  } finally {
    libredwg.dwg_free(ptr)
  }
}

function collect(db) {
  const entities = [...db.entities]
  for (const block of db.tables.BLOCK_RECORD.entries) {
    entities.push(...(block.entities ?? []))
  }
  const attribs = []
  for (const insert of entities.filter(entity => entity.type === 'INSERT')) {
    attribs.push(...(insert.attribs ?? []))
  }
  return {
    attdefs: entities.filter(entity => entity.type === 'ATTDEF'),
    attribs
  }
}

function attdefs(db) {
  return collect(db).attdefs
}

function readExample2018Dxf() {
  return readFileSync(join(testData, 'example_2018.dxf'), 'utf8')
}

async function convertDxfText(dxf) {
  const libredwg = await LibreDwg.create(wasmDir)
  const ptr = libredwg.dwg_read_data(
    new TextEncoder().encode(dxf),
    Dwg_File_Type.DXF
  )
  assert.ok(ptr)
  try {
    return libredwg.convert(ptr)
  } finally {
    libredwg.dwg_free(ptr)
  }
}

/**
 * Dwg_Entity_ATTDEF stores the DXF group 1 default text in `default_value`,
 * while TEXT/ATTRIB store it in `text_value`. Converting an ATTDEF must not
 * fall back to the generic text base and lose that value.
 */
test('DWG ATTDEF exports its default text (DXF group 1)', async () => {
  const defs = attdefs(await convert('example_2000.dwg'))
  assert.ok(defs.length > 0)
  assert.equal(defs.find(e => e.tag === 'ATRIBUTO')?.text.text, 'at')
  assert.equal(defs.find(e => e.tag === 'ETIKEDO')?.text.text, 'valoro')
})

test('DXF ATTDEF exports its default text (DXF group 1)', async () => {
  const defs = attdefs(await convert('example_2000.dxf'))
  assert.ok(defs.length > 0)
  assert.equal(defs.find(e => e.tag === 'ATRIBUTO')?.text.text, 'at')
  assert.equal(defs.find(e => e.tag === 'ETIKEDO')?.text.text, 'valoro')
})

test('R2013 DWG ATTDEF keeps non-trivial default text', async () => {
  const defs = attdefs(await convert('2013/gh44-error.dwg'))
  assert.equal(
    defs.find(e => e.tag === 'TITLE1')?.text.text,
    'SPRINKLER LAYOUT'
  )
  assert.equal(defs.find(e => e.tag === 'SCALE')?.text.text, '1:')
})

test('ATTRIB keeps its DXF group 1 value, unlike ATTDEF default text', async () => {
  const { attribs } = collect(await convert('example_2000.dxf'))
  assert.equal(
    attribs.find(e => e.tag === 'ETIKEDO')?.text.text,
    'valoro de la teksto en bloko'
  )
})

test('DXF ATTDEF lock position flag (DXF 280) matches AutoCAD', async () => {
  const dxf = readExample2018Dxf().replace(
    '  2\r\nATRIBUTO\r\n 70\r\n     0\r\n280\r\n     0',
    '  2\r\nATRIBUTO\r\n 70\r\n     0\r\n280\r\n     1'
  )
  const defs = attdefs(await convertDxfText(dxf))
  const locked = defs.find(e => e.tag === 'ATRIBUTO')
  assert.ok(locked)
  assert.equal(locked.lockPositionFlag, true)
  assert.equal(
    defs.find(e => e.tag === 'ETIKEDO')?.lockPositionFlag,
    false
  )
})

test('DXF ATTRIB lock position flag (DXF 280) matches AutoCAD', async () => {
  const dxf = readExample2018Dxf().replace(
    '  2\r\nETIKEDO\r\n 70\r\n     0\r\n280\r\n     0\r\n  0\r\nSEQEND\r\n  5\r\n191',
    '  2\r\nETIKEDO\r\n 70\r\n     0\r\n280\r\n     1\r\n  0\r\nSEQEND\r\n  5\r\n191'
  )
  const { attribs } = collect(await convertDxfText(dxf))
  assert.equal(attribs.find(e => e.handle === '192')?.lockPositionFlag, true)
})

test('R2018 multiline ATTDEF exports the embedded MTEXT AutoCAD displays', async () => {
  const dxf = readExample2018Dxf().replace(
    '  2\r\nATRIBUTO\r\n 70\r\n     0\r\n280\r\n     0\r\n  0\r\nMTEXT',
    [
      '  2\r\nATRIBUTO\r\n 70\r\n     0\r\n280\r\n     0',
      ' 71\r\n     4',
      '101\r\nEmbedded Object',
      ' 10\r\n1.0',
      ' 20\r\n2.0',
      ' 30\r\n0.0',
      ' 40\r\n2.5',
      ' 41\r\n10.0',
      ' 71\r\n     1',
      ' 72\r\n     5',
      '  1\r\nline1\\Pline2',
      '  0\r\nMTEXT'
    ].join('\r\n')
  )
  const defs = attdefs(await convertDxfText(dxf))
  const def = defs.find(e => e.tag === 'ATRIBUTO')
  assert.ok(def)
  assert.equal(def.mtextFlag, 4)
  assert.equal(def.text.text, 'at')
  assert.equal(def.mtext.text, 'line1\\Pline2')
  assert.deepEqual(def.mtext.insertionPoint, { x: 1, y: 2, z: 0 })
  assert.equal(def.mtext.rectWidth, 10)
  assert.equal(def.mtext.attachmentPoint, 1)
})
