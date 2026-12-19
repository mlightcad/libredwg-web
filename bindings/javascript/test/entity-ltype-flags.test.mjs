import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const wasmDir = join(__dirname, '..', 'wasm')
const dxfFixture = join(__dirname, 'fixtures/r2000-entity-ltype-flags.dxf')
const dwgFixture = join(__dirname, 'fixtures/r2000-entity-ltype-flags.dwg')

function convert(libredwg, content, fileType) {
  const ptr = libredwg.dwg_read_data(content, fileType)
  assert.ok(ptr)
  try {
    return libredwg.convertEx(ptr)
  } finally {
    libredwg.dwg_free(ptr)
  }
}

function lineTypeByHandle(database, handle) {
  const entity = database.entities.find(
    e => String(e.handle).toUpperCase() === handle
  )
  assert.ok(entity, `missing entity ${handle}`)
  return entity.lineType ?? ''
}

function assertLinetypes(database) {
  assert.equal(lineTypeByHandle(database, '10'), '')
  assert.equal(lineTypeByHandle(database, '11').toUpperCase(), 'BYBLOCK')
  assert.equal(lineTypeByHandle(database, '12').toUpperCase(), 'CONTINUOUS')
  assert.equal(lineTypeByHandle(database, '13').toUpperCase(), 'DASHED')
  assert.equal(lineTypeByHandle(database, '14').toUpperCase(), 'BYBLOCK')
}

/**
 * DXF group 6 already names ByBlock / Continuous, so handle lookup succeeds.
 */
test('R2000 DXF entity linetypes survive conversion', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const { database } = convert(
    libredwg,
    readFileSync(dxfFixture, 'utf8'),
    Dwg_File_Type.DXF
  )
  assertLinetypes(database)
})

/**
 * R2000+ DWG stores ByLayer / ByBlock / Continuous in ltype_flags and omits
 * the LTYPE handle. Handle lookup alone therefore reports those overrides as
 * empty, which consumers treat as ByLayer.
 */
test('R2000 DWG entity linetype flags survive conversion', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const { database } = convert(
    libredwg,
    readFileSync(dwgFixture),
    Dwg_File_Type.DWG
  )
  assertLinetypes(database)
})
