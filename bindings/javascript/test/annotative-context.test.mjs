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

test('exports annotative object contexts and scales', async () => {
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

    const assertContextBase = (context, handle) => {
      assert.equal(context.handle, handle)
      assert.equal(context.ownerHandle, '103')
      assert.equal(context.classVersion, 4)
      assert.equal(context.isDefault, false)
      assert.equal(context.scaleHandle, '30')
    }

    const mtexts = database.objects.MTEXTOBJECTCONTEXTDATA
    assert.equal(mtexts?.length, 1)
    const [mtext] = mtexts
    assertContextBase(mtext, '120')
    assert.equal(mtext.attachmentPoint, 5)
    assert.deepEqual(mtext.xAxisDirection, { x: 1, y: 0, z: 0 })
    assert.deepEqual(mtext.insertionPoint, { x: 3, y: 4, z: 0 })
    assert.equal(mtext.rectWidth, 20)
    assert.equal(mtext.rectHeight, 6)
    assert.equal(mtext.extentsWidth, 18.5)
    assert.equal(mtext.extentsHeight, 5.5)
    assert.equal(mtext.columnType, 2)
    assert.equal(mtext.columnCount, 2)
    assert.equal(mtext.columnWidth, 9)
    assert.equal(mtext.columnGutter, 1.5)
    assert.equal(mtext.columnAutoHeight, false)
    assert.equal(mtext.columnFlowReversed, false)
    assert.deepEqual(mtext.columnHeights, [3, 2.5])

    const texts = database.objects.TEXTOBJECTCONTEXTDATA
    assert.equal(texts?.length, 1)
    const [text] = texts
    assertContextBase(text, '121')
    assert.equal(text.horizontalMode, 1)
    assert.ok(Math.abs(text.rotation - Math.PI / 6) < 1e-12)
    assert.deepEqual(text.insertionPoint, { x: 7, y: 8 })
    assert.deepEqual(text.alignmentPoint, { x: 9, y: 10 })

    const blkRefs = database.objects.BLKREFOBJECTCONTEXTDATA
    assert.equal(blkRefs?.length, 1)
    const [blkRef] = blkRefs
    assertContextBase(blkRef, '122')
    assert.ok(Math.abs(blkRef.rotation - Math.PI / 2) < 1e-12)
    assert.deepEqual(blkRef.insertionPoint, { x: 2, y: 3, z: 0 })
    assert.deepEqual(blkRef.scaleFactor, { x: 2, y: 2, z: 1 })

    const alDims = database.objects.ALDIMOBJECTCONTEXTDATA
    assert.equal(alDims?.length, 1)
    const [alDim] = alDims
    assertContextBase(alDim, '123')
    const dimBlock = database.tables.BLOCK_RECORD.entries.find(
      btr => btr.handle === alDim.blockHandle
    )
    assert.equal(dimBlock?.name, '*D1')
    assert.equal(alDim.flag293, true)
    assert.deepEqual(alDim.textPosition, { x: 4, y: 5 })
    assert.equal(alDim.isDefaultTextPosition, true)
    assert.equal(alDim.textRotation, 0.25)
    assert.equal(alDim.dimtofl, true)
    assert.equal(alDim.dimsoxd, false)
    assert.equal(alDim.dimatfit, 1)
    assert.equal(alDim.dimtix, true)
    assert.equal(alDim.dimtmove, 0)
    assert.equal(alDim.overrideCode, 0)
    assert.equal(alDim.hasArrow2, true)
    assert.equal(alDim.flipArrow2, false)
    assert.equal(alDim.flipArrow1, true)
    assert.deepEqual(alDim.dimensionLinePoint, { x: 6, y: 7, z: 0 })

    for (const [key, handle] of [
      ['*A3', mtext.handle],
      ['*A4', text.handle],
      ['*A5', blkRef.handle],
      ['*A6', alDim.handle]
    ]) {
      assert.equal(annotationScales?.entries[key], handle)
    }
  } finally {
    libredwg.dwg_free(ptr)
  }
})
