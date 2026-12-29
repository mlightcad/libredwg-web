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

function attdefs(db) {
  const entities = [...db.entities]
  for (const block of db.tables.BLOCK_RECORD.entries) {
    entities.push(...(block.entities ?? []))
  }
  return entities.filter(entity => entity.type === 'ATTDEF')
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
