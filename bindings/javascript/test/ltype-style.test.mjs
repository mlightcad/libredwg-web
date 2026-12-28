import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const packageRoot = join(__dirname, '..')

async function convert(content, fileType) {
  const libredwg = await LibreDwg.create(join(packageRoot, 'wasm'))
  const ptr = libredwg.dwg_read_data(content, fileType)
  assert.ok(ptr)
  try {
    return libredwg.convert(ptr)
  } finally {
    libredwg.dwg_free(ptr)
  }
}

test('DWG complex linetypes preserve referenced text styles', async () => {
  const db = await convert(
    readFileSync(join(packageRoot, '../../test/test-data/2013/gh44-error.dwg')),
    Dwg_File_Type.DWG
  )
  const linetype = db.tables.LTYPE.entries.find(
    entry => entry.name === 'SPRLINETYPE'
  )
  assert.ok(linetype)
  const style = db.tables.STYLE.entries.find(entry => entry.handle === '16BE')
  assert.ok(style)

  assert.deepEqual(
    linetype.pattern.map(element => element.styleObjectId),
    [undefined, style.handle, undefined, undefined, style.handle, undefined]
  )
  assert.equal(linetype.pattern[1].text, 'SPR')
})

test('DXF complex linetypes preserve text and shape styles', async () => {
  const pairs = [
    [0, 'SECTION'],
    [2, 'HEADER'],
    [9, '$ACADVER'],
    [1, 'AC1015'],
    [0, 'ENDSEC'],
    [0, 'SECTION'],
    [2, 'TABLES'],

    [0, 'TABLE'],
    [2, 'STYLE'],
    [5, '3'],
    [100, 'AcDbSymbolTable'],
    [70, 2],
    [0, 'STYLE'],
    [5, '30'],
    [330, '3'],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbTextStyleTableRecord'],
    [2, 'LTYPE_TEXT'],
    [70, 0],
    [40, 0],
    [41, 1],
    [50, 0],
    [71, 0],
    [42, 1],
    [3, 'romans.shx'],
    [4, ''],
    [0, 'STYLE'],
    [5, '31'],
    [330, '3'],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbTextStyleTableRecord'],
    [2, ''],
    [70, 1],
    [40, 0],
    [41, 1],
    [50, 0],
    [71, 0],
    [42, 1],
    [3, 'ltypeshp.shx'],
    [4, ''],
    [0, 'ENDTAB'],

    [0, 'TABLE'],
    [2, 'LTYPE'],
    [5, '5'],
    [100, 'AcDbSymbolTable'],
    [70, 2],
    [0, 'LTYPE'],
    [5, '40'],
    [330, '5'],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbLinetypeTableRecord'],
    [2, 'COMPLEX'],
    [70, 0],
    [3, 'Complex'],
    [72, 65],
    [73, 3],
    [40, 3],
    [49, 1],
    [74, 0],
    [49, -1],
    [74, 2],
    [75, 0],
    [340, '30'],
    [46, 1],
    [50, 0],
    [44, 0],
    [45, 0],
    [9, 'GAS'],
    [49, -1],
    [74, 4],
    [75, 130],
    [340, '31'],
    [46, 1],
    [50, 0],
    [44, 0],
    [45, 0],
    [0, 'LTYPE'],
    [5, '41'],
    [330, '5'],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbLinetypeTableRecord'],
    [2, 'SIMPLE'],
    [70, 0],
    [3, 'Simple'],
    [72, 65],
    [73, 2],
    [40, 2],
    [49, 1],
    [74, 0],
    [49, -1],
    [74, 0],
    [0, 'ENDTAB'],

    [0, 'ENDSEC'],
    [0, 'EOF']
  ]
  const dxf = pairs.map(([code, value]) => `${code}\n${value}\n`).join('')
  const db = await convert(dxf, Dwg_File_Type.DXF)
  const complex = db.tables.LTYPE.entries.find(
    entry => entry.name === 'COMPLEX'
  )
  const simple = db.tables.LTYPE.entries.find(entry => entry.name === 'SIMPLE')
  assert.ok(complex)
  assert.ok(simple)
  assert.deepEqual(
    complex.pattern.map(element => element.styleObjectId),
    [undefined, '30', '31']
  )
  assert.equal(complex.pattern[1].text, 'GAS')
  assert.deepEqual(
    simple.pattern.map(element => element.styleObjectId),
    [undefined, undefined]
  )
})
