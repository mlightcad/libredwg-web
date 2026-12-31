import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const packageRoot = join(__dirname, '..')
const wasmDir = join(packageRoot, 'wasm')
const testData = join(packageRoot, '../../test/test-data')

const convert = async file => {
  const libredwg = await LibreDwg.create(wasmDir)
  const ptr = libredwg.dwg_read_data(
    readFileSync(join(testData, file)),
    file.endsWith('.dxf') ? Dwg_File_Type.DXF : Dwg_File_Type.DWG
  )
  assert.ok(ptr)
  try {
    return libredwg.convertEx(ptr).database
  } finally {
    libredwg.dwg_free(ptr)
  }
}

/** The variables by name, as AcDbVariableDictionary lists them. */
const variables = database => {
  const { DICTIONARY, DICTIONARYVAR } = database.objects
  const find = handle => DICTIONARY.find(item => item.handle === handle)
  const root = DICTIONARY.find(item => item.entries.AcDbVariableDictionary)
  const entries = find(root?.entries.AcDbVariableDictionary)?.entries ?? {}
  return Object.fromEntries(
    Object.entries(entries).map(([name, handle]) => [
      name,
      DICTIONARYVAR.find(item => item.handle === handle)?.value
    ])
  )
}

/** Read the DICTIONARYVAR objects directly from an ASCII DXF file. */
const dxfVariables = file => {
  const lines = readFileSync(join(testData, file), 'latin1').split(/\r?\n/)
  const objects = []
  let current = null
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i])
    const value = lines[i + 1]
    if (code === 0) {
      current = null
      if (value === 'DICTIONARYVAR') {
        current = { handle: '', ownerHandle: '', schema: 0, value: '' }
        objects.push(current)
      }
    } else if (!current) continue
    else if (code === 5) current.handle = value
    // The first 330 is a reactor. The owner is the last one.
    else if (code === 330) current.ownerHandle = value
    else if (code === 280) current.schema = Number(value)
    else if (code === 1) current.value = value
  }
  return objects
}

const byHandle = objects =>
  [...objects].sort((a, b) => a.handle.localeCompare(b.handle))

for (const name of [
  '2000/PolyLine2D',
  '2004/Leader',
  '2007/Leader',
  'example_2010',
  'example_2013',
  'example_2018'
]) {
  test(`exports the variables of ${name} as in its DXF`, async () => {
    const expected = byHandle(dxfVariables(`${name}.dxf`))
    assert.ok(expected.length > 10)
    for (const file of [`${name}.dwg`, `${name}.dxf`]) {
      const { objects } = await convert(file)
      assert.deepEqual(byHandle(objects.DICTIONARYVAR), expected, file)
      // The variables are not in the list of dictionaries too.
      const handles = new Set(expected.map(item => item.handle))
      assert.ok(!objects.DICTIONARY.some(item => handles.has(item.handle)))
    }
  })
}

test('gives values that the header does not have', async () => {
  // The header has XCLIPFRAME only since R2004.
  const r2000 = await convert('example_2000.dwg')
  assert.equal(r2000.header.XCLIPFRAME, 0)
  assert.equal(variables(r2000).XCLIPFRAME, '2')
  assert.equal(variables(await convert('2000/PolyLine2D.dwg')).XCLIPFRAME, '0')
  assert.equal(
    variables(await convert('2013/gh44-error.dwg')).CANNOSCALE,
    '1:55'
  )
})

test('exports an empty value as an empty string', async () => {
  assert.equal(variables(await convert('sample_2000.dwg')).PROJECTNAME, '')
})

test('exports an empty list without variables', async () => {
  const { objects } = await convert('2000/entities-2d.dwg')
  assert.deepEqual(objects.DICTIONARYVAR, [])
})
