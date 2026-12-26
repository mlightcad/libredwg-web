import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const wasmDir = join(packageRoot, 'wasm')
const testData = join(packageRoot, '..', '..', 'test', 'test-data')

function convertSplines(libredwg, content, fileType) {
  const ptr = libredwg.dwg_read_data(content, fileType)
  assert.ok(ptr)
  try {
    const { database } = libredwg.convertEx(ptr)
    const blocks = database.tables.BLOCK_RECORD.entries
    const splines = [database, ...blocks]
      .flatMap(owner => owner.entities ?? [])
      .filter(entity => entity.type === 'SPLINE')
    // Model space entities are listed twice, in the database and in the block.
    return new Map(splines.map(spline => [spline.handle.toUpperCase(), spline]))
  } finally {
    libredwg.dwg_free(ptr)
  }
}

/** Handle to group 70 of every SPLINE in a DXF file. */
function splineFlagsInDxf(file) {
  const lines = readFileSync(file, 'latin1').split(/\r?\n/)
  const flags = new Map()
  let handle
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i])
    const value = lines[i + 1].trim()
    if (code === 0) handle = value === 'SPLINE' ? '' : undefined
    else if (handle === '' && code === 5) handle = value.toUpperCase()
    else if (handle && code === 70) flags.set(handle, Number(value))
  }
  return flags
}

/**
 * The same drawing saved as DWG and DXF. The converter used to return
 * LibreDWG's 'splineflags', which is 9 for a spline created from fit points
 * and made consumers read it as closed.
 */
for (const [name, count] of [
  ['example_r13', 2],
  ['example_r14', 2],
  ['example_2000', 2],
  ['example_2004', 2],
  ['example_2007', 2],
  ['example_2010', 2],
  ['example_2013', 2],
  ['example_2018', 2],
  ['2018/Dynblocks', 12]
]) {
  test(`SPLINE flag of ${name}.dwg matches group 70 of the DXF`, async () => {
    const libredwg = await LibreDwg.create(wasmDir)
    const splines = convertSplines(
      libredwg,
      readFileSync(join(testData, `${name}.dwg`)),
      Dwg_File_Type.DWG
    )
    const expected = splineFlagsInDxf(join(testData, `${name}.dxf`))
    assert.equal(expected.size, count)
    assert.deepEqual(
      new Map([...splines].map(([handle, spline]) => [handle, spline.flag])),
      expected
    )
  })
}

test('SPLINE flag keeps closed, periodic and rational bits from DXF', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const spline = (handle, flag) =>
    `0\nSPLINE\n5\n${handle}\n100\nAcDbEntity\n8\n0\n100\nAcDbSpline\n` +
    `70\n${flag}\n71\n3\n72\n8\n73\n4\n` +
    [0, 0, 0, 0, 1, 1, 1, 1].map(knot => `40\n${knot}\n`).join('') +
    [0, 1, 2, 0].map(x => `10\n${x}\n20\n${x * x}\n30\n0\n`).join('')
  const splines = convertSplines(
    libredwg,
    '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n0\nENDSEC\n' +
      '0\nSECTION\n2\nENTITIES\n' +
      spline('100', 8) +
      spline('101', 9) +
      spline('102', 11) +
      spline('103', 12) +
      '0\nENDSEC\n0\nEOF\n',
    Dwg_File_Type.DXF
  )
  assert.deepEqual(
    [...splines.values()].map(({ flag }) => flag),
    [8, 9, 11, 12]
  )
})

/**
 * R2013+ keeps the closed state of a fit-point spline in bit 4 of
 * 'splineflags', and LibreDWG does not copy it to 'flag'. No test drawing has
 * such a spline, so the field is changed after reading.
 */
test('SPLINE flag has the closed bit of splineflags', async () => {
  const libredwg = await LibreDwg.create(wasmDir)
  const read = libredwg.dwg_dynapi_entity_data
  libredwg.dwg_dynapi_entity_data = function (entity, field) {
    const value = read.call(this, entity, field)
    return field === 'splineflags' ? value | 4 : value
  }
  const splines = convertSplines(
    libredwg,
    readFileSync(join(testData, 'example_2018.dwg')),
    Dwg_File_Type.DWG
  )
  assert.deepEqual(
    [...splines.values()].map(({ flag }) => flag),
    [1065, 1065]
  )
})
