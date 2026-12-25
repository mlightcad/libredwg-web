import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const packageRoot = join(__dirname, '..')
const wasmDir = join(packageRoot, 'wasm')
const fixtureDxf = join(__dirname, 'fixtures/annotative-tolerance.dxf')

test('exports annotative TOLERANCE and LEADER contexts', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const ptr = libredwg.dwg_read_data(
    readFileSync(fixtureDxf),
    Dwg_File_Type.DXF
  )
  assert.ok(ptr)
  try {
    const { database } = libredwg.convertEx(ptr)
    const contexts = database.objects.FCFOBJECTCONTEXTDATA
    assert.equal(contexts?.length, 1)

    const [context] = contexts
    assert.equal(context.handle, '104')
    assert.equal(context.ownerHandle, '103')
    assert.equal(context.classVersion, 3)
    assert.equal(context.isDefault, true)
    assert.equal(context.scaleHandle, '30')
    assert.deepEqual(context.location, { x: 10, y: 5, z: 0 })
    assert.deepEqual(context.horizontalDirection, { x: 1, y: 0, z: 0 })

    const annotationScales = database.objects.DICTIONARY.find(
      dict => dict.handle === '103'
    )
    assert.equal(annotationScales?.entries['*A1'], context.handle)

    const scale = database.objects.SCALE?.find(
      item => item.handle === context.scaleHandle
    )
    assert.ok(scale)
    assert.equal(scale.ownerHandle, '2F')
    assert.equal(scale.name, '2:1')
    assert.equal(scale.paperUnits, 2)
    assert.equal(scale.drawingUnits, 1)
    assert.equal(scale.isUnitScale, false)
    assert.equal(scale.flag, 0)

    const leaders = database.objects.LEADEROBJECTCONTEXTDATA
    assert.equal(leaders?.length, 1)
    const [leader] = leaders
    assert.equal(leader.handle, '105')
    assert.equal(leader.ownerHandle, '103')
    assert.equal(leader.classVersion, 3)
    assert.equal(leader.isDefault, false)
    assert.equal(leader.scaleHandle, '30')
    assert.deepEqual(leader.points, [
      { x: 0, y: 0, z: 0 },
      { x: 5, y: 2, z: 0 },
      { x: 8, y: 2, z: 0 }
    ])
    assert.equal(leader.flag290, true)
    assert.deepEqual(leader.xDirection, { x: 1, y: 0, z: 0 })
    assert.deepEqual(leader.insertionPointOffset, { x: 0.5, y: 0.25, z: 0 })
    assert.deepEqual(leader.endPointProjection, { x: 8, y: 2, z: 0 })
    assert.equal(annotationScales?.entries['*A2'], leader.handle)
  } finally {
    libredwg.dwg_free(ptr)
  }
})
