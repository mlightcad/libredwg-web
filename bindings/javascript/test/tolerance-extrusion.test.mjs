import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const packageRoot = join(__dirname, '..')
const wasmDir = join(packageRoot, 'wasm')
const fixture = join(
  packageRoot,
  '..',
  '..',
  'test',
  'test-data',
  '2018',
  'fcfobjectcontextdata.dxf'
)

/**
 * TOLERANCE 210/220/230 used to be rejected by the DXF importer, and the
 * recovery then swallowed the ENTITIES ENDSEC, dropping the OBJECTS section.
 */
test('reads TOLERANCE extrusion and the following OBJECTS from DXF', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const ptr = libredwg.dwg_read_data(
    readFileSync(fixture),
    Dwg_File_Type.DXF
  )
  assert.ok(ptr)
  try {
    const { database } = libredwg.convertEx(ptr)
    const tolerances = database.entities.filter(e => e.type === 'TOLERANCE')
    assert.equal(tolerances.length, 1)
    assert.equal(tolerances[0].handle, '30040')
    assert.deepEqual(tolerances[0].extrusionDirection, { x: 0, y: 0, z: 1 })
    assert.deepEqual(tolerances[0].insertionPoint, { x: 10.25, y: 20.5, z: 0 })

    const annotationScales = database.objects.DICTIONARY.find(
      dict => dict.handle === '30042'
    )
    assert.equal(annotationScales?.entries['*A1'], '30050')
  } finally {
    libredwg.dwg_free(ptr)
  }
})
