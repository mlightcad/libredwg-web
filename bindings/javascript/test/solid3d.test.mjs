import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const sabBytes = new Uint8Array([
  ...new TextEncoder().encode('ASM BinaryFile4'),
  0x1c,
  0x57,
  0x00,
  0x11
])

test('copies SAB bytes via embind without truncating at NUL', () => {
  const libredwg = Object.create(LibreDwg.prototype)
  const heap = [0xaa, ...sabBytes, 0xbb]
  libredwg.wasmInstance = {
    // Matches the exported embind *_wrapper: number[] of byte values.
    dwg_ptr_to_unsigned_char_array: (pointer, length) =>
      heap.slice(pointer, pointer + length)
  }

  const copied = libredwg.dwg_copy_bytes_from_heap(1, sabBytes.length)

  assert.deepEqual(copied, sabBytes)
  heap[2] ^= 0xff
  assert.deepEqual(copied, sabBytes)
})

test('rejects invalid WASM heap byte ranges', () => {
  const libredwg = Object.create(LibreDwg.prototype)
  libredwg.wasmInstance = {
    dwg_ptr_to_unsigned_char_array: () => null
  }

  assert.throws(() => libredwg.dwg_copy_bytes_from_heap(2, 2), RangeError)
  assert.throws(() => libredwg.dwg_copy_bytes_from_heap(-1, 1), RangeError)
  assert.throws(() => libredwg.dwg_copy_bytes_from_heap(0, 1), RangeError)
  assert.throws(
    () => libredwg.dwg_copy_bytes_from_heap(1, LibreDwg.MAX_SAB_BYTES + 1),
    RangeError
  )
})

test('converts 3DSOLID SAB pointers to owned bytes', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  const values = {
    version: 2,
    acis_empty: 0,
    acis_data: 128,
    sab_size: sabBytes.length,
    has_revision_guid: 0,
    history_id: 0
  }
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => 38,
    dwg_dynapi_entity_data: (_entity, field) => values[field],
    dwg_dynapi_entity_field_offset: () => -1,
    dwg_ref_get_id: () => undefined,
    dwg_copy_bytes_from_heap: (pointer, length) => {
      assert.equal(pointer, 128)
      assert.equal(length, sabBytes.length)
      return sabBytes.slice()
    }
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.getCommonAttrs = () => ({ handle: 'SOLID1', layer: '0' })

  const solid = converter.convert(1)

  assert.equal(solid?.type, '3DSOLID')
  assert.deepEqual(solid?.sabBytes, sabBytes)
  assert.equal(solid?.data, undefined)
})

test('converts legacy 3DSOLID SAT pointers to text', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  const satText = 'body $1 $2 $-1 $-1 #\nEnd-of-ACIS-data'
  const values = {
    version: 1,
    acis_empty: 0,
    acis_data: 128,
    sab_size: 0,
    has_revision_guid: 0,
    history_id: 0
  }
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => 38,
    dwg_dynapi_entity_data: (_entity, field) => values[field],
    dwg_dynapi_entity_field_offset: () => -1,
    dwg_ref_get_id: () => undefined,
    UTF8ToString: pointer => {
      assert.equal(pointer, 128)
      return satText
    }
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.getCommonAttrs = () => ({ handle: 'SOLID2', layer: '0' })

  const solid = converter.convert(1)

  assert.equal(solid?.type, '3DSOLID')
  assert.equal(solid?.data, satText)
  assert.equal(solid?.sabBytes, undefined)
})

test('prefers SAB when sab_size is set even if version is missing', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  const values = {
    version: 0,
    acis_empty: 0,
    acis_data: 128,
    sab_size: sabBytes.length,
    has_revision_guid: 0,
    history_id: 0
  }
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => 38,
    dwg_dynapi_entity_data: (_entity, field) => values[field],
    dwg_dynapi_entity_field_offset: () => -1,
    dwg_ref_get_id: () => undefined,
    dwg_copy_bytes_from_heap: () => sabBytes.slice(),
    UTF8ToString: () => {
      throw new Error('should not decode binary SAB as UTF-8')
    }
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.getCommonAttrs = () => ({ handle: 'SOLID4', layer: '0' })

  const solid = converter.convert(1)
  assert.deepEqual(solid?.sabBytes, sabBytes)
  assert.equal(solid?.data, undefined)
})

test('keeps converting when a 3DSOLID SAB pointer is incomplete', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  const values = {
    version: 2,
    acis_empty: 0,
    acis_data: 0,
    sab_size: 10,
    has_revision_guid: 0,
    history_id: 0
  }
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => 38,
    dwg_dynapi_entity_data: (_entity, field) => values[field],
    dwg_ref_get_id: () => undefined
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.getCommonAttrs = () => ({ handle: 'SOLID3', layer: '0' })

  const solid = converter.convert(1)
  assert.equal(solid?.type, '3DSOLID')
  assert.equal(solid?.sabBytes, undefined)
  assert.equal(solid?.data, undefined)
})

test('converts REGION SAB and legacy SAT payloads', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  const satText = 'point $-1 1 2 3 #'
  const values = {
    version: 2,
    acis_empty: 0,
    acis_data: 128,
    sab_size: sabBytes.length,
    has_revision_guid: 0,
    history_id: 0
  }
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => 37,
    dwg_dynapi_entity_data: (_entity, field) => values[field],
    dwg_dynapi_entity_field_offset: () => -1,
    dwg_ref_get_id: () => undefined,
    dwg_copy_bytes_from_heap: (pointer, length) => {
      assert.equal(pointer, 128)
      assert.equal(length, sabBytes.length)
      return sabBytes.slice()
    },
    UTF8ToString: pointer => {
      assert.equal(pointer, 128)
      return satText
    }
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.getCommonAttrs = () => ({ handle: 'REGION1', layer: '0' })

  const binary = converter.convert(1)
  assert.equal(binary?.type, 'REGION')
  assert.equal(binary?.subclassMarker, 'AcDbModelerGeometry')
  assert.deepEqual(binary?.sabBytes, sabBytes)
  assert.equal(binary?.data, undefined)

  values.version = 1
  values.sab_size = 0
  const text = converter.convert(1)
  assert.equal(text?.type, 'REGION')
  assert.equal(text?.data, satText)
  assert.equal(text?.sabBytes, undefined)

  values.version = 2
  values.sab_size = 10
  values.acis_data = 0
  const broken = converter.convert(1)
  assert.equal(broken?.type, 'REGION')
  assert.equal(broken?.sabBytes, undefined)
  assert.equal(broken?.data, undefined)
})

test('retains the two real REGION SAB payloads after freeing their DWG', async () => {
  const libredwg = await LibreDwg.create(
    new URL('../wasm/', import.meta.url).pathname
  )
  const fixture = readFileSync(
    new URL('../../../test/test-data/example_2013.dwg', import.meta.url)
  )
  const drawing = libredwg.dwg_read_data(fixture, Dwg_File_Type.DWG)
  assert.ok(drawing)

  let regions
  let copies
  try {
    regions = libredwg
      .convertEx(drawing)
      .database.entities.filter(entity => entity.type === 'REGION')
    assert.equal(regions.length, 2)
    assert.deepEqual(
      regions.map(region => region.sabBytes?.length).sort((a, b) => a - b),
      [1709, 2196]
    )
    copies = regions.map(region => region.sabBytes.slice())
  } finally {
    libredwg.dwg_free(drawing)
  }
  for (let i = 0; i < regions.length; i++) {
    assert.deepEqual(regions[i].sabBytes, copies[i])
  }
})

test('retains real legacy REGION SAT text after freeing its DWG', async () => {
  const libredwg = await LibreDwg.create(
    new URL('../wasm/', import.meta.url).pathname
  )
  const fixture = readFileSync(
    new URL('../../../test/test-data/example_2000.dwg', import.meta.url)
  )
  const drawing = libredwg.dwg_read_data(fixture, Dwg_File_Type.DWG)
  assert.ok(drawing)
  let regions
  try {
    regions = libredwg
      .convertEx(drawing)
      .database.entities.filter(entity => entity.type === 'REGION')
  } finally {
    libredwg.dwg_free(drawing)
  }
  assert.equal(regions.length, 2)
  for (const region of regions) {
    assert.equal(region.version, 1)
    assert.equal(typeof region.data, 'string')
    assert.match(region.data, /\bpoint\b/)
    assert.equal(region.sabBytes, undefined)
  }
})
