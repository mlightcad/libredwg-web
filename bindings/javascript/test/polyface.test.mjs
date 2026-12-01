import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const wasmDir = join(__dirname, '..', 'wasm')
const fixture = join(__dirname, 'fixtures/polyface.dxf')

function convertDxf(libredwg, text) {
  const ptr = libredwg.dwg_read_data(text, Dwg_File_Type.DXF)
  assert.ok(ptr)
  try {
    return libredwg.convertEx(ptr)
  } finally {
    libredwg.dwg_free(ptr)
  }
}

/**
 * A polyface mesh was dropped as an unknown entity. Its point vertices and its
 * signed 1-based face indices must come through unchanged.
 */
test('decodes the points and faces of a polyface mesh', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const { database, stats } = convertDxf(
    libredwg,
    readFileSync(fixture, 'utf8')
  )

  const meshes = database.entities.filter(
    e => e.type === 'POLYLINE2D' && (e.flag & 64) !== 0
  )
  assert.equal(meshes.length, 1)
  const points = meshes[0].vertices.filter(v => (v.flag & 64) !== 0)
  const faces = meshes[0].vertices.filter(v => (v.flag & 64) === 0)
  assert.deepEqual(
    points.map(v => [v.x, v.y, v.z]),
    [
      [0, 0, 0],
      [10, 0, 0],
      [10, 10, 0],
      [0, 10, 0],
      [5, 5, 8]
    ]
  )
  // 0 is an unused slot and a negative index hides that edge
  assert.deepEqual(
    faces.map(v => [
      v.polyfaceIndex0,
      v.polyfaceIndex1,
      v.polyfaceIndex2,
      v.polyfaceIndex3
    ]),
    [
      [1, 2, 5, 0],
      [2, -3, 5, 0],
      [1, 4, 3, 2]
    ]
  )
  assert.equal(stats.unknownEntityCount, 0)
  assert.equal(stats.invalidMeshCount, 0)
})

/**
 * A face index past the last point must be reported, not hidden.
 */
test('counts a polyface mesh whose face indices are out of range', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  // The first face record is the first one whose group 73 is 5
  const lines = readFileSync(fixture, 'utf8').split(/\r?\n/)
  const at = lines.findIndex((l, i) => l === '73' && lines[i + 1] === '5')
  assert.ok(at > 0)
  lines[at + 1] = '99'

  const { database, stats } = convertDxf(libredwg, lines.join('\n'))
  const meshes = database.entities.filter(e => e.type === 'POLYLINE2D')
  assert.equal(meshes.length, 1)
  // The mesh itself is intact; only the bad index is reported
  assert.equal(meshes[0].vertices.filter(v => (v.flag & 64) !== 0).length, 5)
  assert.equal(stats.invalidMeshCount, 1)
})

/**
 * Covers the DWG decode path. example_2000 stores its polyface vertices as a
 * first/last handle range (R13 to R2000) and example_2013 as an owned handle
 * list (R2004 and later), so the two files exercise both walks. The DXF twin
 * of each file is the reference.
 */
const testData = join(__dirname, '../../../test/test-data')

function polyfaces(database) {
  return database.entities
    .filter(e => e.type === 'POLYLINE2D' && (e.flag & 64) !== 0)
    .map(e => ({
      points: e.vertices
        .filter(v => (v.flag & 64) !== 0)
        // DXF text keeps 16 digits, so compare coordinates at 6 decimals
        .map(v => [v.x, v.y, v.z].map(c => Number(c.toFixed(6)))),
      faces: e.vertices
        .filter(v => (v.flag & 64) === 0)
        .map(v => [
          v.polyfaceIndex0,
          v.polyfaceIndex1,
          v.polyfaceIndex2,
          v.polyfaceIndex3
        ])
    }))
}

for (const name of ['example_2000', 'example_2013']) {
  test(`decodes polyface meshes from ${name}.dwg like its DXF twin`, async () => {
    const libredwg = await LibreDwg.create(wasmDir)
    const dwgPtr = libredwg.dwg_read_data(
      readFileSync(join(testData, `${name}.dwg`)),
      Dwg_File_Type.DWG
    )
    assert.ok(dwgPtr)
    let dwg
    try {
      dwg = libredwg.convertEx(dwgPtr)
    } finally {
      libredwg.dwg_free(dwgPtr)
    }
    const dxf = convertDxf(
      libredwg,
      readFileSync(join(testData, `${name}.dxf`), 'utf8')
    )

    const fromDwg = polyfaces(dwg.database)
    assert.ok(fromDwg.length > 0)
    assert.ok(fromDwg[0].points.length > 0)
    assert.ok(fromDwg[0].faces.length > 0)
    assert.deepEqual(fromDwg, polyfaces(dxf.database))
    assert.equal(dwg.stats.unknownEntityCount, 0)
    assert.equal(dwg.stats.invalidMeshCount, 0)
  })
}
