import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const testData = join(packageRoot, '../../test/test-data')

/**
 * Converts a drawing. `preview` can replace the graphics LibreDWG returns for
 * the objects of a class it doesn't know.
 */
async function convert(file, preview) {
  const libredwg = await LibreDwg.create(join(packageRoot, 'wasm'))
  if (preview) {
    const original = libredwg.dwg_entity_get_preview.bind(libredwg)
    libredwg.dwg_entity_get_preview = ptr => preview(original(ptr))
  }
  const dwg = libredwg.dwg_read_data(
    readFileSync(join(testData, file)),
    Dwg_File_Type.DWG
  )
  try {
    const { database, stats } = libredwg.convertEx(dwg)
    const proxies = database.entities.filter(
      entity => entity.type === 'ACAD_PROXY_ENTITY'
    )
    return { database, stats, proxies }
  } finally {
    libredwg.dwg_free(dwg)
  }
}

// A floor plan with 25 TCH_* objects. The two TCH_BLOCK_INSERT have no
// graphics, only the 8-byte header of an empty stream.
const PLAN = '2013/gh109_1.dwg'

test('entities of unknown classes become proxies with their graphics', async () => {
  const { stats, proxies } = await convert(PLAN)

  const classes = {}
  for (const { originalDxfName } of proxies) {
    classes[originalDxfName] = (classes[originalDxfName] ?? 0) + 1
  }
  assert.deepEqual(classes, {
    TCH_WALL: 9,
    TCH_OPENING: 7,
    TCH_COLUMN: 3,
    TCH_AXIS_LABEL: 1,
    TCH_DIMENSION2: 2,
    TCH_RECTSTAIR: 1
  })
  assert.equal(stats.unknownEntityCount, 2)
})

test('a proxy keeps its class, common attributes and all bytes', async () => {
  const { database, proxies } = await convert(PLAN)

  const stair = proxies.find(e => e.originalDxfName === 'TCH_RECTSTAIR')
  const { graphicsData, ...rest } = stair
  assert.equal(rest.subclassMarker, 'AcDbProxyEntity')
  assert.equal(rest.proxyEntityClassId, 498)
  assert.equal(rest.applicationEntityClassId, 529)
  assert.equal(database.classes[529 - 500].dxfName, 'TCH_RECTSTAIR')
  assert.equal(rest.layer, 'STAIR')
  assert.match(rest.handle, /^[0-9A-F]+$/)
  assert.equal(rest.graphicsDataSize, 10330)
  assert.equal(graphicsData.length, 2 * 10330)
  // The stream starts with its size: 10330 = 0x285A
  assert.equal(graphicsData.slice(0, 8), '5A280000')
})

test('entities without graphics are still counted as unknown', async () => {
  for (const preview of [() => null, bytes => bytes && bytes.slice(0, 8)]) {
    const { stats, proxies } = await convert(PLAN, preview)
    assert.equal(proxies.length, 0)
    assert.equal(stats.unknownEntityCount, 25)
  }
})

test('the size in the stream header is not trusted', async () => {
  const { proxies } = await convert(PLAN, bytes => {
    bytes?.fill(0xff, 0, 4)
    return bytes
  })
  const stair = proxies.find(e => e.originalDxfName === 'TCH_RECTSTAIR')
  assert.equal(stair.graphicsDataSize, 10330)
  assert.equal(stair.graphicsData.length, 2 * 10330)
})

test('surfaces LibreDWG does not know stay surfaces', async () => {
  const { database, stats, proxies } = await convert('2004/Surface.dwg')
  assert.equal(proxies.length, 0)
  assert.equal(stats.unknownEntityCount, 0)
  assert.equal(database.entities.filter(e => e.type === 'SURFACE').length, 5)
})
