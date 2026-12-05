import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const packageRoot = join(__dirname, '..')
const wasmDir = join(packageRoot, 'wasm')
const fixture = join(__dirname, 'fixtures/turkish_text_R2018.dxf')

test('LAYOUT converts embedded AcDbPlotSettings', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const fileContent = readFileSync(fixture)
  const ptr = libredwg.dwg_read_data(fileContent, Dwg_File_Type.DXF)
  assert.ok(ptr)
  try {
    const { database } = libredwg.convertEx(ptr)
    const layouts = database.objects.LAYOUT
    assert.ok(layouts.length >= 1)

    const model = layouts.find(l => l.layoutName === 'Model')
    assert.ok(model, 'expected Model layout')
    assert.ok(model.plotSettings, 'expected embedded plotSettings')

    const ps = model.plotSettings
    assert.equal(ps.paperSize, 'A3')
    assert.equal(ps.paperWidth, 420)
    assert.equal(ps.paperHeight, 297)
    assert.equal(ps.marginLeft, 7.5)
    assert.equal(ps.marginBottom, 20)
    assert.equal(ps.marginRight, 7.5)
    assert.equal(ps.marginTop, 20)
    assert.equal(ps.plotPaperUnit, 1)
    assert.equal(ps.plotRotation, 0)
    assert.equal(ps.plotType, 5)
    assert.equal(ps.standardScaleType, 16)
    assert.equal(ps.shadePlotMode, 0)
    assert.equal(ps.shadePlotResolution, 2)
    assert.equal(ps.shadePlotCustomDPI, 300)
    assert.equal(ps.layoutFlag, 1024)
    assert.equal(model.shadePlotId, ps.shadePlotId)
  } finally {
    libredwg.dwg_free(ptr)
  }
})
