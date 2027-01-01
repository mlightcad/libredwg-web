import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { Dwg_File_Type, Dwg_Object_Type, LibreDwg } from '../dist/libredwg-web.js'

const wasmDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'wasm')

const sabBytes = new Uint8Array([
  ...new TextEncoder().encode('ASM BinaryFile4'),
  0x1c,
  0x57,
  0x00,
  0x11
])

test('preserves generic SURFACE aliased as PLANESURFACE with owned SAB', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  const payload = sabBytes.slice()
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => Dwg_Object_Type.DWG_TYPE_PLANESURFACE,
    dwg_object_get_dxfname: () => 'SURFACE',
    dwg_object_get_type: () => 500,
    dwg_dynapi_entity_data: (_entity, field) => {
      if (field === 'version') return 2
      if (field === 'acis_empty') return 0
      if (field === 'acis_data') return 0x1000
      if (field === 'sab_size') return payload.length
      if (field === 'has_revision_guid') return 0
      if (field === 'history_id') return 0
      return undefined
    },
    dwg_dynapi_entity_field_offset: () => -1,
    dwg_ref_get_id: () => undefined,
    dwg_copy_bytes_from_heap: (pointer, length) => {
      assert.equal(pointer, 0x1000)
      assert.equal(length, payload.length)
      return payload.slice()
    },
    dwg_object_get_acds_sab: () => {
      throw new Error('entity SAB should be preferred over AcDs leftovers')
    }
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.getCommonAttrs = () => ({ handle: 'SURF1', layer: '0' })

  const surface = converter.convert(1)
  assert.equal(surface?.type, 'SURFACE')
  assert.equal(surface?.subclassMarker, 'AcDbSurface')
  assert.equal(surface?.version, 2)
  assert.deepEqual(surface?.sabBytes, sabBytes)
  payload[0] ^= 0xff
  assert.deepEqual(surface?.sabBytes, sabBytes)
})

test('falls back to AcDs for UNKNOWN SURFACE and ignores other unknowns', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  let dxfname = 'SURFACE'
  let lookups = 0
  const payload = sabBytes.slice()
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => 0xfffe,
    dwg_object_get_dxfname: () => dxfname,
    dwg_object_get_type: () => 500,
    dwg_dynapi_entity_data: () => undefined,
    dwg_dynapi_entity_field_offset: () => -1,
    dwg_ref_get_id: () => undefined,
    dwg_entity_get_preview: () => null,
    dwg_object_get_acds_sab: () => {
      lookups++
      return payload.slice()
    }
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.getCommonAttrs = () => ({ handle: 'SURF2', layer: '0' })

  const surface = converter.convert(1)
  assert.equal(surface?.type, 'SURFACE')
  assert.equal(surface?.subclassMarker, 'AcDbSurface')
  assert.deepEqual(surface?.sabBytes, sabBytes)
  assert.equal(lookups, 1)

  dxfname = 'OTHER'
  assert.equal(converter.convert(1), undefined)
  assert.equal(lookups, 1)
})

test('converts native PLANESURFACE (not only aliased SURFACE dxfname)', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  const payload = sabBytes.slice()
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => Dwg_Object_Type.DWG_TYPE_PLANESURFACE,
    dwg_object_get_dxfname: () => 'PLANESURFACE',
    dwg_object_get_type: () => 500,
    dwg_dynapi_entity_data: (_entity, field) => {
      if (field === 'version') return 2
      if (field === 'acis_empty') return 0
      if (field === 'acis_data') return 0x1000
      if (field === 'sab_size') return payload.length
      if (field === 'has_revision_guid') return 0
      if (field === 'history_id') return 0
      if (field === 'u_isolines') return 6
      if (field === 'v_isolines') return 6
      return undefined
    },
    dwg_dynapi_entity_field_offset: () => -1,
    dwg_ref_get_id: () => undefined,
    dwg_copy_bytes_from_heap: () => payload.slice(),
    dwg_object_get_acds_sab: () => {
      throw new Error('entity SAB should be preferred')
    }
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.getCommonAttrs = () => ({ handle: 'D1', layer: '0' })

  const surface = converter.convert(1)
  assert.equal(surface?.type, 'SURFACE')
  assert.equal(surface?.uIsolineDensity, 6)
  assert.equal(surface?.vIsolineDensity, 6)
  assert.deepEqual(surface?.sabBytes, sabBytes)
})

test('converts UNKNOWN procedural surfaces via class dxfname', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  const payload = sabBytes.slice()
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => 0xfffe,
    // LibreDWG overwrites obj->dxfname to "UNKNOWN_ENT" for unhandled classes.
    dwg_object_get_dxfname: () => 'UNKNOWN_ENT',
    dwg_object_get_type: () => 542,
    dwg_dynapi_entity_data: () => undefined,
    dwg_dynapi_entity_field_offset: () => -1,
    dwg_ref_get_id: () => undefined,
    dwg_object_get_acds_sab: () => payload.slice()
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.classes = [
    ...Array.from({ length: 42 }, () => ({ dxfName: 'PAD' })),
    { dxfName: 'REVOLVEDSURFACE' }
  ]
  converter.getCommonAttrs = () => ({ handle: 'DA', layer: '0' })

  const surface = converter.convert(1)
  assert.equal(surface?.type, 'SURFACE')
  assert.equal(surface?.uIsolineDensity, 6)
  assert.equal(surface?.vIsolineDensity, 6)
  assert.deepEqual(surface?.sabBytes, sabBytes)
})

test('clamps garbage isolines and defaults each axis independently', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  const payload = sabBytes.slice()
  const values = {
    version: 2,
    acis_empty: 0,
    acis_data: 0x1000,
    sab_size: payload.length,
    has_revision_guid: 0,
    history_id: 0,
    u_isolines: 12,
    v_isolines: 99999
  }
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => Dwg_Object_Type.DWG_TYPE_PLANESURFACE,
    dwg_object_get_dxfname: () => 'PLANESURFACE',
    dwg_object_get_type: () => 500,
    dwg_dynapi_entity_data: (_entity, field) => values[field],
    dwg_dynapi_entity_field_offset: () => -1,
    dwg_ref_get_id: () => undefined,
    dwg_copy_bytes_from_heap: () => payload.slice(),
    dwg_object_get_acds_sab: () => null
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.getCommonAttrs = () => ({ handle: 'ISO1', layer: '0' })

  let surface = converter.convert(1)
  assert.equal(surface?.uIsolineDensity, 12)
  assert.equal(surface?.vIsolineDensity, 6)

  values.u_isolines = -1
  values.v_isolines = 8
  surface = converter.convert(1)
  assert.equal(surface?.uIsolineDensity, 6)
  assert.equal(surface?.vIsolineDensity, 8)

  delete values.u_isolines
  delete values.v_isolines
  surface = converter.convert(1)
  assert.equal(surface?.uIsolineDensity, 6)
  assert.equal(surface?.vIsolineDensity, 6)
})

test('reports missing SURFACE payloads', async () => {
  const { LibreEntityConverter } = await import(
    '../lib/converter/entityConverter.js'
  )
  const libredwg = {
    dwg_object_to_entity: () => 1,
    dwg_object_to_entity_tio: () => 2,
    dwg_object_get_fixedtype: () => 0xfffe,
    dwg_object_get_dxfname: () => 'SURFACE',
    dwg_object_get_type: () => 500,
    dwg_dynapi_entity_data: () => undefined,
    dwg_dynapi_entity_field_offset: () => -1,
    dwg_ref_get_id: () => undefined,
    dwg_object_get_acds_sab: () => null
  }
  const converter = new LibreEntityConverter(libredwg)
  converter.getCommonAttrs = () => ({ handle: 'SURF3', layer: '0' })

  const originalWarn = console.warn
  const warnings = []
  console.warn = (...args) => warnings.push(args)
  try {
    const surface = converter.convert(1)
    assert.equal(surface?.type, 'SURFACE')
    assert.equal(surface?.sabBytes, undefined)
    assert.deepEqual(warnings, [
      ['Missing SURFACE AcDs payload, handle:', 'SURF3']
    ])
  } finally {
    console.warn = originalWarn
  }
})

test('converts a real DXF SURFACE with AcDs SAB after free', async () => {
  const pairs = [
    [0, 'SECTION'],
    [2, 'HEADER'],
    [9, '$ACADVER'],
    [1, 'AC1027'],
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'CLASSES'],
    [0, 'CLASS'],
    [1, 'SURFACE'],
    [2, 'AcDbSurface'],
    [3, 'ObjectDBX Classes'],
    [90, '1025'],
    [91, '0'],
    [280, '0'],
    [281, '1'],
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'ENTITIES'],
    [0, 'SURFACE'],
    [5, 'AA'],
    [100, 'AcDbEntity'],
    [8, '0'],
    [100, 'AcDbModelerGeometry'],
    [70, '1'],
    [100, 'AcDbSurface'],
    [71, '6'],
    [72, '6'],
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'ACDSDATA'],
    [0, 'ACDSRECORD'],
    [90, '1'],
    [320, 'AA'],
    [94, '16'],
    [310, '414349532042696E61727946696C6501'],
    [0, 'ENDSEC'],
    [0, 'EOF']
  ]
  const dxf = new TextEncoder().encode(pairs.flat().join('\n') + '\n')
  const libredwg = await LibreDwg.create(wasmDir)
  const drawing = libredwg.dwg_read_data(dxf, Dwg_File_Type.DXF)
  assert.ok(drawing)
  let surface
  try {
    const database = libredwg.convert(drawing)
    surface = database.entities.find(entity => entity.type === 'SURFACE')
    assert.equal(surface?.subclassMarker, 'AcDbSurface')
    assert.equal(surface?.version, 2)
    assert.equal(surface?.uIsolineDensity, 6)
    assert.equal(surface?.vIsolineDensity, 6)
    assert.deepEqual(
      surface?.sabBytes,
      Uint8Array.from([...new TextEncoder().encode('ACIS BinaryFile'), 1])
    )
  } finally {
    libredwg.dwg_free(drawing)
  }
  assert.deepEqual(
    surface.sabBytes,
    Uint8Array.from([...new TextEncoder().encode('ACIS BinaryFile'), 1])
  )
})

test('copies AcDs payloads and rejects invalid sizes', () => {
  const libredwg = Object.create(LibreDwg.prototype)
  let size = sabBytes.length
  const heap = [0xaa, ...sabBytes]
  libredwg.wasmInstance = {
    dwg_object_get_acds_sab: () => ({ pointer: 1, size }),
    dwg_ptr_to_unsigned_char_array: (pointer, length) =>
      heap.slice(pointer, pointer + length)
  }

  const bytes = libredwg.dwg_object_get_acds_sab(1)
  heap[1] ^= 0xff
  assert.deepEqual(bytes, sabBytes)
  size = LibreDwg.MAX_SAB_BYTES + 1
  assert.throws(() => libredwg.dwg_object_get_acds_sab(1), RangeError)
})

test('associates real AcDs records by handle and ignores non-SAB data', async () => {
  const pairs = [
    [0, 'SECTION'],
    [2, 'HEADER'],
    [9, '$ACADVER'],
    [1, 'AC1027'],
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'ENTITIES'],
    [0, 'LINE'],
    [5, 'AA'],
    [100, 'AcDbEntity'],
    [8, '0'],
    [100, 'AcDbLine'],
    [10, '0'],
    [20, '0'],
    [30, '0'],
    [11, '1'],
    [21, '0'],
    [31, '0'],
    [0, 'LINE'],
    [5, 'BB'],
    [100, 'AcDbEntity'],
    [8, '0'],
    [100, 'AcDbLine'],
    [10, '0'],
    [20, '1'],
    [30, '0'],
    [11, '1'],
    [21, '1'],
    [31, '0'],
    [0, 'LINE'],
    [5, 'CC'],
    [100, 'AcDbEntity'],
    [8, '0'],
    [100, 'AcDbLine'],
    [10, '0'],
    [20, '2'],
    [30, '0'],
    [11, '1'],
    [21, '2'],
    [31, '0'],
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'ACDSDATA'],
    [0, 'ACDSRECORD'],
    [90, '1'],
    [320, 'AA'],
    [94, '16'],
    [310, '414349532042696E61727946696C6500'],
    [0, 'ACDSRECORD'],
    [90, '1'],
    [320, 'AA'],
    [94, '16'],
    [310, '414349532042696E61727946696C6501'],
    [0, 'ACDSRECORD'],
    [90, '0'],
    [320, 'AA'],
    [94, '3'],
    [310, '010203'],
    [0, 'ACDSRECORD'],
    [90, '1'],
    [320, 'BB'],
    [94, '16'],
    [310, '414349532042696E61727946696C6502'],
    [0, 'ACDSRECORD'],
    [90, '0'],
    [320, 'CC'],
    [94, '3'],
    [310, '010203'],
    [0, 'ENDSEC'],
    [0, 'EOF']
  ]
  const dxf = new TextEncoder().encode(pairs.flat().join('\n') + '\n')
  const libredwg = await LibreDwg.create(wasmDir)
  const drawing = libredwg.dwg_read_data(dxf, Dwg_File_Type.DXF)
  assert.ok(drawing)
  const records = new Map()
  try {
    const wasm = libredwg.wasmInstance
    for (let i = 0; i < wasm.dwg_get_num_objects(drawing); i++) {
      const object = wasm.dwg_get_object(drawing, i)
      const handle = libredwg.dwg_object_get_handle_object(object).value
      records.set(handle, libredwg.dwg_object_get_acds_sab(object))
    }
    assert.equal(libredwg.dwg_object_get_acds_sab(0), null)
  } finally {
    libredwg.dwg_free(drawing)
  }
  const signature = new TextEncoder().encode('ACIS BinaryFile')
  assert.deepEqual(records.get(170n), Uint8Array.from([...signature, 1]))
  assert.deepEqual(records.get(187n), Uint8Array.from([...signature, 2]))
  assert.equal(records.get(204n), null)
})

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
  const libredwg = await LibreDwg.create(wasmDir)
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
  const libredwg = await LibreDwg.create(wasmDir)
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
