import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const wasmDir = join(__dirname, '..', 'wasm')
const fixture = join(__dirname, 'fixtures/mesh.dxf')

/**
 * A subdivision MESH used to be dropped as UNKNOWN_ENT. Its level-0 control
 * mesh (vertices plus the count-prefixed face list) must come through.
 */
test('decodes the control mesh of a subdivision MESH', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const ptr = libredwg.dwg_read_data(
    readFileSync(fixture, 'utf8'),
    Dwg_File_Type.DXF
  )
  assert.ok(ptr)
  try {
    const { database, stats } = libredwg.convertEx(ptr)
    const meshes = database.entities.filter(e => e.type === 'MESH')
    assert.equal(meshes.length, 1)
    const mesh = meshes[0]
    // DXF 91 (not 71, which is the mesh version and is 2 in the fixture)
    assert.equal(mesh.subdivisionLevel, 3)
    assert.equal(mesh.vertices.length, 5 * 3)
    assert.deepEqual(Array.from(mesh.vertices.slice(12, 15)), [5, 5, 8])
    // Four triangles then one quad, each face prefixed by its vertex count
    assert.deepEqual(
      Array.from(mesh.faces),
      [3, 0, 1, 4, 3, 1, 2, 4, 3, 2, 3, 4, 3, 3, 0, 4, 4, 0, 3, 2, 1]
    )
    assert.equal(stats.unknownEntityCount, 0)
    assert.equal(stats.invalidMeshCount, 0)
  } finally {
    libredwg.dwg_free(ptr)
  }
})

/**
 * A face index past the end of the vertex array must be reported, not hidden.
 */
test('counts a MESH whose face indices are out of range', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  // Line 166 is the first vertex index of the first face
  const lines = readFileSync(fixture, 'utf8').split(/\r?\n/)
  assert.equal(lines[165], '0')
  lines[165] = '99'
  const ptr = libredwg.dwg_read_data(lines.join('\n'), Dwg_File_Type.DXF)
  assert.ok(ptr)
  try {
    const { database, stats } = libredwg.convertEx(ptr)
    assert.equal(database.entities.filter(e => e.type === 'MESH').length, 1)
    assert.equal(stats.invalidMeshCount, 1)
  } finally {
    libredwg.dwg_free(ptr)
  }
})

/**
 * Covers the DWG decode path (the DXF fixture only covers DXF input) with a
 * sample file the repository already ships: Surface.dwg holds two subdivision
 * meshes, and its DXF twin is the reference.
 */
const testData = join(__dirname, '../../../test/test-data/2004')

function readMeshes(libredwg, file, type) {
  const ptr = libredwg.dwg_read_data(
    type === Dwg_File_Type.DXF
      ? readFileSync(join(testData, file), 'utf8')
      : readFileSync(join(testData, file)),
    type
  )
  assert.ok(ptr)
  try {
    const { database, stats } = libredwg.convertEx(ptr)
    return {
      stats,
      meshes: database.entities
        .filter(e => e.type === 'MESH')
        .map(m => ({
          subdivisionLevel: m.subdivisionLevel,
          // DXF text keeps 16 digits, so compare coordinates at 6 decimals
          vertices: Array.from(m.vertices, c => Number(c.toFixed(6))),
          faces: Array.from(m.faces)
        }))
    }
  } finally {
    libredwg.dwg_free(ptr)
  }
}

test('decodes subdivision MESH entities from a DWG file like its DXF twin', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const dwg = readMeshes(libredwg, 'Surface.dwg', Dwg_File_Type.DWG)
  const dxf = readMeshes(libredwg, 'Surface.dxf', Dwg_File_Type.DXF)

  assert.equal(dwg.meshes.length, 2)
  assert.deepEqual(
    dwg.meshes.map(m => [m.vertices.length / 3, m.faces.length]),
    [
      [14, 30],
      [169, 714]
    ]
  )
  assert.deepEqual(dwg.meshes, dxf.meshes)
  assert.equal(dwg.stats.invalidMeshCount, 0)
})
