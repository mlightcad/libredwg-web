import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const wasmDir = join(__dirname, '..', 'wasm')
const testData = join(__dirname, '..', '..', '..', 'test', 'test-data')

const BLOCK_HEADER = 49

/**
 * Reads the block records of a drawing. `fields` replace those of every
 * BLOCK_HEADER after reading: test-data has no unloaded xref and no overlay.
 */
async function readBlocks(content, type, fields = {}) {
  const libredwg = await LibreDwg.create(wasmDir)
  const getData = libredwg.dwg_dynapi_entity_data
  libredwg.dwg_dynapi_entity_data = (ptr, field) => {
    const object = ptr && libredwg.dwg_obj_generic_to_object(ptr)
    return field in fields &&
      object &&
      libredwg.dwg_object_get_fixedtype(object) === BLOCK_HEADER
      ? fields[field]
      : getData.call(libredwg, ptr, field)
  }
  const data = libredwg.dwg_read_data(content, type)
  const { database } = libredwg.convertEx(data)
  libredwg.dwg_free(data)
  return database.tables.BLOCK_RECORD.entries
}

const readDwg = (file, fields) =>
  readBlocks(readFileSync(join(testData, file)), Dwg_File_Type.DWG, fields)

const isXref = block => (block.flags & (4 | 8)) !== 0

test('xrefs of a DWG have their path', async () => {
  const blocks = await readDwg('2013/gh44-error.dwg')
  assert.equal(blocks.filter(isXref).length, 2)
  for (const block of blocks) {
    if (isXref(block)) assert.ok(block.xrefPath.endsWith(`\\${block.name}.dwg`))
    else assert.equal(block.xrefPath, undefined)
    assert.equal(block.isUnloaded, undefined)
  }
})

test('the text of an ordinary block is not a path', async () => {
  // Group 1 of "Bed - Queen" is BED_QUEENSIZE.
  const blocks = await readDwg('2018/Dynblocks.dwg')
  assert.ok(blocks.some(block => block.name === 'Bed - Queen'))
  assert.ok(blocks.every(block => block.xrefPath === undefined))
})

test('only xrefs are reported as unloaded', async () => {
  // Drawings can have the bit in layouts and ordinary blocks too.
  const blocks = await readDwg('2013/gh44-error.dwg', { xref_loaded: 1 })
  for (const block of blocks) {
    assert.equal(block.isUnloaded, isXref(block) ? true : undefined)
  }
})

test('overlays have a path and a state', async () => {
  const fields = { flag: 8, xref_pname: '..\\PLAN.dwg', xref_loaded: 1 }
  const [block] = await readDwg('2000/Line.dwg', fields)
  assert.equal(block.xrefPath, '..\\PLAN.dwg')
  assert.equal(block.isUnloaded, true)

  const [noPath] = await readDwg('2000/Line.dwg', { ...fields, xref_pname: '' })
  assert.equal(noPath.xrefPath, undefined)
})

function editDxf(file, edit) {
  const lines = readFileSync(join(testData, file), 'utf8').split(/\r?\n/)
  const records = []
  let current = []
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim()
    if (code === '0' && current.length) {
      records.push(current)
      current = []
    }
    current.push([code, lines[i + 1]])
  }
  if (current.length) records.push(current)
  const result = []
  for (let record of records) {
    record = edit(record) || record
    result.push(record)
  }
  return result
    .flat()
    .map(([code, value]) => `${code}\n${value}\n`)
    .join('')
}

const recordName = record => record.find(([code]) => code === '2')?.[1]

function setBlock(record, flags, path, unloaded = false) {
  const result = []
  for (const [code, value] of record) {
    if (code === '70') {
      result.push(['70', String(flags)])
      if (unloaded) result.push(['71', '1'])
    } else if (code === '1') {
      result.push(['1', path])
    } else {
      result.push([code, value])
    }
  }
  return result
}

test('a DXF has the path of xrefs, but not the text of ordinary blocks', async () => {
  // Both blocks are in millimeters: group 70 = 4 of BLOCK_RECORD is the
  // insertion units, not the xref flag.
  const dxf = editDxf('example_2018.dxf', record => {
    if (record[0][1] !== 'BLOCK') return record
    if (recordName(record) === 'bloko')
      return setBlock(record, 2, 'BLOKO_OLD', true)
    if (recordName(record) === 'CIRKLO_PUNKTOJ')
      return setBlock(record, 4, 'plans/CIRKLO.dwg')
    return record
  })
  const blocks = await readBlocks(dxf, Dwg_File_Type.DXF)
  const get = name => blocks.find(block => block.name === name)
  assert.equal(get('bloko').flags & 12, 0)
  assert.equal(get('bloko').insertionUnits, 4)
  assert.equal(get('bloko').xrefPath, undefined)
  assert.equal(get('bloko').isUnloaded, undefined)
  assert.equal(get('CIRKLO_PUNKTOJ').flags & 12, 4)
  assert.equal(get('CIRKLO_PUNKTOJ').xrefPath, 'plans/CIRKLO.dwg')
  assert.equal(get('CIRKLO_PUNKTOJ').isUnloaded, undefined)
})

for (const version of [
  'r13',
  'r14',
  '2000',
  '2004',
  '2007',
  '2010',
  '2013',
  '2018'
]) {
  test(`DXF ${version} keeps xref attachments, overlays and unloaded state`, async () => {
    const dxf = editDxf(`example_${version}.dxf`, record => {
      if (record[0][1] !== 'BLOCK') return record
      const name = recordName(record)?.toUpperCase()
      if (name === 'BLOKO') return setBlock(record, 4, 'plans/one.dwg', true)
      if (name === 'CIRKLO_PUNKTOJ')
        return setBlock(record, 12, '..\\plans\\two.dwg')
      return record
    })
    const blocks = await readBlocks(dxf, Dwg_File_Type.DXF)
    const get = name =>
      blocks.find(block => block.name.toUpperCase() === name.toUpperCase())
    assert.equal(get('bloko').flags & 12, 4)
    assert.equal(get('bloko').xrefPath, 'plans/one.dwg')
    assert.equal(get('bloko').isUnloaded, true)
    assert.equal(get('CIRKLO_PUNKTOJ').flags & 12, 12)
    assert.equal(get('CIRKLO_PUNKTOJ').xrefPath, '..\\plans\\two.dwg')
    assert.equal(get('CIRKLO_PUNKTOJ').isUnloaded, undefined)
  })
}

for (const mode of ['missing', 'zero', 'wrong', 'late']) {
  test(`DXF xrefs are matched to their block records with a ${mode} owner`, async () => {
    const dxf = editDxf('example_2018.dxf', record => {
      if (record[0][1] !== 'BLOCK') return record
      const name = recordName(record)
      if (name !== 'bloko' && name !== 'CIRKLO_PUNKTOJ') return record
      const owner = record.find(([code]) => code === '330')
      let result = setBlock(record, 4, `plans/${name}.dwg`).filter(
        ([code]) => code !== '330'
      )
      if (mode === 'zero') result.splice(2, 0, ['330', '0'])
      if (mode === 'wrong') result.splice(2, 0, ['330', '1F'])
      if (mode === 'late') result.push(owner)
      return result
    })
    const blocks = await readBlocks(dxf, Dwg_File_Type.DXF)
    for (const name of ['bloko', 'CIRKLO_PUNKTOJ']) {
      const block = blocks.find(b => b.name === name)
      assert.equal(block.flags & 12, 4)
      assert.equal(block.xrefPath, `plans/${name}.dwg`)
    }
    const model = blocks.find(b => b.name === '*Model_Space')
    assert.equal(model.flags & 12, 0)
    assert.equal(model.xrefPath, undefined)
  })
}

test('R12 DXF keeps the paths of xrefs', async () => {
  const dxf = editDxf('example_r12.dxf', record => {
    if (record[0][1] === 'BLOCK' && recordName(record) === 'BLOKO')
      return setBlock(record, 4, 'plans/legacy.dwg')
    if (record[0][1] === 'BLOCK' && recordName(record) === 'CIRKLO_PUNKTOJ')
      return setBlock(record, 0, 'ORDINARY')
    return record
  })
  const blocks = await readBlocks(dxf, Dwg_File_Type.DXF)
  assert.equal(
    blocks.find(b => b.name === 'BLOKO').xrefPath,
    'plans/legacy.dwg'
  )
  assert.equal(
    blocks.find(b => b.name === 'CIRKLO_PUNKTOJ').xrefPath,
    undefined
  )
})

test('R13 and R14 xrefs are unloaded by the ACAD_UNLOAD extension dictionary', async () => {
  for (const version of ['r13', 'r14']) {
    const dxf = editDxf(`example_${version}.dxf`, record => {
      if (record[0][1] === 'BLOCK' && recordName(record) === 'BLOKO')
        return setBlock(record, 4, 'plans/one.dwg')
      if (record[0][1] === 'BLOCK_RECORD' && recordName(record) === 'BLOKO') {
        const result = record.slice()
        const xdict = result.findIndex(
          ([code, value]) => code === '102' && value === '{ACAD_XDICTIONARY'
        )
        if (xdict >= 0) result.splice(xdict, 3)
        result.splice(
          2,
          0,
          ['102', '{ACAD_XDICTIONARY'],
          ['360', 'FFF0'],
          ['102', '}']
        )
        return result
      }
      if (record[0][1] === 'EOF') {
        return [
          ['0', 'DICTIONARY'],
          ['5', 'FFF0'],
          ['330', '17D'],
          ['100', 'AcDbDictionary'],
          ['280', '1'],
          ['281', '1'],
          ['3', 'ACAD_UNLOAD'],
          ['360', 'FFF1'],
          ['0', 'IDBUFFER'],
          ['5', 'FFF1'],
          ['330', 'FFF0'],
          ['100', 'AcDbIdBuffer'],
          ...record
        ]
      }
      return record
    })
    // Move the new objects into the OBJECTS section.
    const start = dxf.indexOf('0\nDICTIONARY\n5\nFFF0\n')
    const end = dxf.indexOf('0\nEOF\n')
    const objects = dxf.slice(start, end)
    const before = dxf.slice(0, start)
    const sectionEnd = before.lastIndexOf('0\nENDSEC\n')
    const fixed =
      before.slice(0, sectionEnd) +
      objects +
      before.slice(sectionEnd) +
      dxf.slice(end)
    const blocks = await readBlocks(fixed, Dwg_File_Type.DXF)
    const block = blocks.find(b => b.name === 'BLOKO')
    assert.equal(block.handle, '17D')
    assert.equal(block.xrefPath, 'plans/one.dwg')
    assert.equal(block.isUnloaded, true)
  }
})
