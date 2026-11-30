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
 * Covers the DWG decode path (the DXF fixture only covers DXF input). The
 * subdivision mesh lives inside a block, not in model space.
 */
test('decodes a subdivision MESH from a DWG file', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const ptr = libredwg.dwg_read_data(
    readFileSync(join(__dirname, 'fixtures/unicorn-mesh.dwg')),
    Dwg_File_Type.DWG
  )
  assert.ok(ptr)
  try {
    const { database, stats } = libredwg.convertEx(ptr)
    const meshes = Object.values(database.tables.BLOCK_RECORD.entries).flatMap(
      block => (block.entities ?? []).filter(e => e.type === 'MESH')
    )
    assert.equal(meshes.length, 1)
    const mesh = meshes[0]
    assert.equal(mesh.subdivisionLevel, 0)
    assert.equal(mesh.vertices.length, 8516 * 3)
    // 17,024 triangles, each prefixed by its vertex count
    assert.equal(mesh.faces.length, 17024 * 4)
    assert.equal(stats.unknownEntityCount, 0)
    assert.equal(stats.invalidMeshCount, 0)
  } finally {
    libredwg.dwg_free(ptr)
  }
})
