import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const packageRoot = join(__dirname, '..')
const wasmDir = join(packageRoot, 'wasm')

const EXPECTED = 'Şap-Sıva ğüİı'

async function readTextEntity(fixtureName) {
  const libredwg = await LibreDwg.create(wasmDir)
  const fileContent = readFileSync(join(__dirname, 'fixtures', fixtureName))
  const ptr = libredwg.dwg_read_data(fileContent, Dwg_File_Type.DXF)
  assert.ok(ptr)
  try {
    const version = libredwg.dwg_get_version_type(ptr)
    const codepage = libredwg.dwg_get_codepage(ptr)
    const { database } = libredwg.convertEx(ptr)
    const texts = database.entities.filter(e => e.type === 'TEXT')
    assert.equal(texts.length, 1)
    return { version, codepage, text: texts[0].text }
  } finally {
    libredwg.dwg_free(ptr)
  }
}

/**
 * R2007+ ASCII DXF is UTF-8 by spec. Some writers (e.g. ezdxf) still set
 * $DWGCODEPAGE to ANSI_1252; decoding with that code page mojibakes TEXT.
 * GH #51.
 */
test('R2018 DXF decodes UTF-8 TEXT despite ANSI_1252 DWGCODEPAGE', async () => {
  const { version, codepage, text } = await readTextEntity(
    'turkish_text_R2018.dxf'
  )
  assert.equal(version.hdr, 'AC1032')
  assert.equal(codepage, 30) // CP_ANSI_1252
  assert.equal(text, EXPECTED)
})

test('R2000 DXF still decodes \\U+ TEXT escapes', async () => {
  const { version, text } = await readTextEntity('turkish_text_R2000.dxf')
  assert.equal(version.hdr, 'AC1015')
  assert.equal(text, EXPECTED)
})
