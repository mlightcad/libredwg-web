import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const wasmDir = join(__dirname, '..', 'wasm')
const testData = join(__dirname, '..', '..', '..', 'test', 'test-data')
const sampleDwg = join(testData, 'example_2000.dwg')
const otherDwg = join(testData, '2000/Leader.dwg')

const isSpace = name => /^\*(MODEL_SPACE|PAPER_SPACE)/i.test(name)

function namedBlocks(database) {
  return database.tables.BLOCK_RECORD.entries.filter(
    block => !isSpace(block.name)
  )
}

function spaceBlocks(database) {
  return database.tables.BLOCK_RECORD.entries.filter(block =>
    isSpace(block.name)
  )
}

function isDeferred(block) {
  return typeof Object.getOwnPropertyDescriptor(block, 'entities')?.get ===
    'function'
}

function snapshotBlock(block) {
  return {
    name: block.name,
    handle: block.handle,
    entities: block.entities.map(entity => ({
      type: entity.type,
      handle: entity.handle,
      layer: entity.layer
    }))
  }
}

async function readDrawing(libredwg, file) {
  const ptr = libredwg.dwg_read_data(readFileSync(file), Dwg_File_Type.DWG)
  assert.ok(ptr)
  return ptr
}

test('lazyBlocks defers named block entities until first access', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const eagerPtr = await readDrawing(libredwg, sampleDwg)
  const lazyPtr = await readDrawing(libredwg, sampleDwg)
  try {
    const eager = libredwg.convertEx(eagerPtr).database
    const { database: lazy } = libredwg.convertEx(lazyPtr, { lazyBlocks: true })

    assert.equal(lazy.entities.length, eager.entities.length)
    const eagerNamed = namedBlocks(eager)
    const lazyNamed = namedBlocks(lazy)
    assert.ok(eagerNamed.some(block => block.entities.length > 0))
    assert.equal(lazyNamed.length, eagerNamed.length)
    assert.ok(spaceBlocks(lazy).length > 0)
    for (const block of spaceBlocks(lazy)) {
      assert.equal(isDeferred(block), false)
    }

    const deferred = lazyNamed.find(block => {
      const eagerBlock = eagerNamed.find(item => item.handle === block.handle)
      return eagerBlock && eagerBlock.entities.length > 0
    })
    assert.ok(deferred)
    assert.equal(isDeferred(deferred), true)

    const eagerMatch = eagerNamed.find(block => block.handle === deferred.handle)
    assert.deepEqual(snapshotBlock(deferred), snapshotBlock(eagerMatch))
    assert.equal(
      Object.getOwnPropertyDescriptor(deferred, 'entities').get,
      undefined
    )

    for (const block of lazyNamed) {
      const match = eagerNamed.find(item => item.handle === block.handle)
      assert.deepEqual(snapshotBlock(block), snapshotBlock(match))
    }
  } finally {
    libredwg.dwg_free(eagerPtr)
    libredwg.dwg_free(lazyPtr)
  }
})

test('dwg_free materializes remaining lazy blocks', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const eagerPtr = await readDrawing(libredwg, sampleDwg)
  const lazyPtr = await readDrawing(libredwg, sampleDwg)
  const eager = libredwg.convertEx(eagerPtr).database
  const lazy = libredwg.convertEx(lazyPtr, { lazyBlocks: true }).database
  libredwg.dwg_free(eagerPtr)
  libredwg.dwg_free(lazyPtr)

  const eagerNamed = namedBlocks(eager)
  for (const block of namedBlocks(lazy)) {
    const match = eagerNamed.find(item => item.handle === block.handle)
    assert.deepEqual(snapshotBlock(block), snapshotBlock(match))
  }
})

test('lazyBlocks keeps converters isolated across drawings', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const firstPtr = await readDrawing(libredwg, sampleDwg)
  const secondPtr = await readDrawing(libredwg, otherDwg)
  try {
    const first = libredwg.convertEx(firstPtr, { lazyBlocks: true }).database
    const second = libredwg.convertEx(secondPtr, { lazyBlocks: true }).database
    const firstBlock = namedBlocks(first).find(isDeferred)
    const secondBlock = namedBlocks(second).find(isDeferred)
    assert.ok(firstBlock)
    assert.ok(secondBlock)
    assert.ok(firstBlock.entities.length > 0)
    assert.ok(secondBlock.entities.length > 0)
    assert.equal(firstBlock.entities[0].ownerBlockRecordSoftId, firstBlock.handle)
    assert.equal(
      secondBlock.entities[0].ownerBlockRecordSoftId,
      secondBlock.handle
    )
  } finally {
    libredwg.dwg_free(firstPtr)
    libredwg.dwg_free(secondPtr)
  }
})

test('convert() accepts lazyBlocks', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const ptr = await readDrawing(libredwg, sampleDwg)
  try {
    const database = libredwg.convert(ptr, { lazyBlocks: true })
    const block = namedBlocks(database).find(isDeferred)
    assert.ok(block)
    assert.ok(block.entities.length > 0)
  } finally {
    libredwg.dwg_free(ptr)
  }
})
