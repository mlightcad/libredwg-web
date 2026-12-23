import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const packageRoot = join(__dirname, '..')
const testData = join(packageRoot, '..', '..', 'test', 'test-data')

async function convertFile(fileName) {
  const libredwg = await LibreDwg.create(join(packageRoot, 'wasm'))
  const isDxf = fileName.endsWith('.dxf')
  const ptr = libredwg.dwg_read_data(
    readFileSync(join(testData, fileName)),
    isDxf ? Dwg_File_Type.DXF : Dwg_File_Type.DWG
  )
  assert.ok(ptr)
  try {
    return libredwg.convert(ptr)
  } finally {
    libredwg.dwg_free(ptr)
  }
}

const dimStyle = (db, name) =>
  db.tables.DIMSTYLE.entries.find(entry => entry.name === name)

for (const fileName of ['2018/Dynblocks.dwg', '2018/Dynblocks.dxf']) {
  test(`DIMSTYLE lineweights and arrow blocks: ${fileName}`, async () => {
    const db = await convertFile(fileName)

    const standard = dimStyle(db, 'Standard')
    assert.equal(standard.DIMLWD, -2)
    assert.equal(standard.DIMLWE, -2)
    assert.equal(standard.DIMBLK, '')

    const feet = dimStyle(db, 'Feet')
    assert.equal(feet.DIMLWD, -1)
    assert.equal(feet.DIMLWE, -1)
    assert.equal(feet.DIMBLK, '_ArchTick')
    assert.equal(feet.DIMLTYPE, '')

    assert.equal(db.header.CELWEIGHT, -1)
    assert.equal(db.header.DIMLWD, -2)
    assert.equal(db.header.DIMLWE, -2)
  })
}

test('DIMSTYLE linetypes are converted to names', async () => {
  const db = await convertFile('2013/gh44-error.dwg')
  const style = dimStyle(db, 'TFS')
  assert.equal(style.DIMLTYPE, 'ByLayer')
  assert.equal(style.DIMLTEX1, 'ByLayer')
  assert.equal(style.DIMLTEX2, 'ByLayer')
})

test('lineweight variables are absent before R2000', async () => {
  const db = await convertFile('example_r14.dwg')
  const style = dimStyle(db, 'ISO-25')
  assert.equal(style.DIMLWD, undefined)
  assert.equal(style.DIMLWE, undefined)
  assert.equal(db.header.CELWEIGHT, undefined)
  assert.equal(db.header.DIMLWD, undefined)
})
