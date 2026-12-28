import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { Dwg_File_Type, LibreDwg } from '../dist/libredwg-web.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const wasmDir = join(__dirname, '..', 'wasm')
const testData = join(__dirname, '..', '..', '..', 'test', 'test-data')

/**
 * Returns the handles of the entities of a block. No drawing in test-data has
 * leftovers in a block, so `edit` changes the list of the block in memory after
 * reading: the entities taken out of it still name the block as their owner.
 */
async function readBlock(file, handle, edit = () => {}) {
  const libredwg = await LibreDwg.create(wasmDir)
  const wasm = libredwg.wasmInstance
  const data = libredwg.dwg_read_data(
    readFileSync(join(testData, file)),
    file.endsWith('.dxf') ? Dwg_File_Type.DXF : Dwg_File_Type.DWG
  )
  const buffer = wasm.stringToNewUTF8('\0'.repeat(8))
  const store = value => {
    wasm.setValue(buffer, value, 'i32')
    return buffer
  }
  const find = h => libredwg.dwg_resolve_handle_silent(data, BigInt(`0x${h}`))
  const header = libredwg.dwg_object_to_object_tio(find(handle))
  const entity = h => libredwg.dwg_object_to_entity_tio(find(h))
  const setEntity = (ptr, type, field, value) =>
    assert.ok(
      wasm.dwg_dynapi_entity_set_value(ptr, type, field, store(value), true)
    )
  edit({
    get: field => libredwg.dwg_dynapi_entity_data(header, field),
    set: (field, value) => setEntity(header, 'BLOCK_HEADER', field, value),
    rename: name => {
      const block = libredwg.dwg_dynapi_entity_data(header, 'block_entity')
      const ptr = libredwg.dwg_object_to_entity_tio(
        libredwg.dwg_ref_get_object(block)
      )
      setEntity(ptr, 'BLOCK', 'name', wasm.stringToNewUTF8(name))
    },
    // A handle in the list of a R2004+ block.
    getListed: (index, h = handle) => {
      const owner = libredwg.dwg_object_to_object_tio(find(h))
      const entities = libredwg.dwg_dynapi_entity_data(owner, 'entities')
      return libredwg.dwg_ptr_to_object_ref_ptr_array(entities, index + 1)[
        index
      ]
    },
    setListed: (index, ref) => {
      const entities = libredwg.dwg_dynapi_entity_data(header, 'entities')
      wasm.setValue(entities + 4 * index, ref, 'i32')
    },
    ref: h => wasm.dwg_add_handleref(data, 4, BigInt(`0x${h}`), find(h)),
    // A link of an entity in a R13-R2000 chain.
    getLink: (h, field) => libredwg.dwg_dynapi_common_data(entity(h), field),
    setLink: (h, field, value) =>
      assert.ok(
        wasm.dwg_dynapi_common_set_value(entity(h), field, store(value), false)
      )
  })
  const { database } = libredwg.convertEx(data)
  libredwg.dwg_free(data)
  return database.tables.BLOCK_RECORD.entries
    .find(block => block.handle === handle)
    .entities.map(entity => entity.handle)
    .sort()
}

// Block CIRKLO_PUNKTOJ: a circle and 12 points.
const symbol = '1B8'
const circle = '1BB'
// The picture of a dimension, e.g. *D10 in R14.
const dimension = '468'
const picture = ['4D9', '4DA', '4DB', '4DC', '4DD', '4DE', '4DF', '4E0', '4E1']

const shortenList = ({ set }) => set('num_owned', 1)

const shortenChain = ({ set, getLink, setLink, ref }) => {
  set('first_entity', getLink('4D9', 'next_entity'))
  set('last_entity', getLink('4E1', 'prev_entity'))
  // Entities inside a chain have nolinks = 1: their neighbours are the
  // previous and the next handle. At the ends the links are written, and empty.
  setLink('4DA', 'nolinks', 0)
  setLink('4DA', 'prev_entity', 0)
  setLink('4DA', 'next_entity', ref('4DB'))
  setLink('4E0', 'nolinks', 0)
  setLink('4E0', 'prev_entity', ref('4DF'))
  setLink('4E0', 'next_entity', 0)
}

test('R2004+: leaves out entities that are not in the list of their block', async () => {
  for (const version of [2004, 2007, 2010, 2013, 2018]) {
    const file = `example_${version}.dwg`
    assert.equal((await readBlock(file, symbol)).length, 13, file)
    assert.deepEqual(await readBlock(file, symbol, shortenList), [circle], file)
  }
})

test('R2004+: recovers entities if the list is damaged', async () => {
  const damages = {
    empty: ({ set }) => set('num_owned', 0),
    missing: ({ set }) => set('entities', 0),
    'no resolvable handle': ({ set, setListed }) => {
      set('num_owned', 1)
      setListed(0, 0)
    },
    'entity of another block': ({ set, getListed, setListed }) => {
      set('num_owned', 2)
      setListed(1, getListed(0, dimension))
    },
    'BLOCK of the block': ({ get, set, setListed }) => {
      set('num_owned', 2)
      setListed(1, get('block_entity'))
    }
  }
  const all = await readBlock('example_2018.dwg', symbol)
  for (const [name, damage] of Object.entries(damages)) {
    const handles = await readBlock('example_2018.dwg', symbol, damage)
    assert.deepEqual(
      all.filter(h => !handles.includes(h)),
      [],
      name
    )
  }
})

test('R2004+: skips dangling and repeated handles without restoring leftovers', async () => {
  for (const version of [2004, 2007, 2010, 2013, 2018]) {
    const file = `example_${version}.dwg`
    const dangling = await readBlock(file, symbol, ({ set, setListed }) => {
      set('num_owned', 2)
      setListed(1, 0)
    })
    assert.deepEqual(dangling, [circle], file)
    const repeated = await readBlock(
      file,
      symbol,
      ({ set, getListed, setListed }) => {
        set('num_owned', 2)
        setListed(1, getListed(0))
      }
    )
    assert.deepEqual([...new Set(repeated)], [circle], file)
  }
})

test('R13-R2000: leaves out entities that are not in the chain of their block', async () => {
  for (const file of [
    'example_r13.dwg',
    'example_r14.dwg',
    'example_2000.dwg'
  ]) {
    assert.deepEqual(await readBlock(file, dimension), picture, file)
    const handles = await readBlock(file, dimension, shortenChain)
    assert.deepEqual(handles, picture.slice(1, -1), file)
  }
})

test('R13-R2000: recovers entities if the chain is damaged', async () => {
  const damages = {
    empty: ({ set }) => {
      set('first_entity', 0)
      set('last_entity', 0)
    },
    'goes on before the first': ({ set, getLink }) =>
      set('first_entity', getLink('4D9', 'next_entity')),
    'goes on after the last': ({ set, getLink }) =>
      set('last_entity', getLink('4E1', 'prev_entity')),
    'leads back in the middle': ({ get, setLink }) =>
      setLink('4DC', 'next_entity', get('first_entity')),
    'null link in the middle': block => {
      shortenChain(block)
      block.setLink('4DC', 'nolinks', 0)
      block.setLink('4DC', 'next_entity', 0)
    },
    'skips entities in the middle': block => {
      shortenChain(block)
      block.setLink('4DB', 'nolinks', 0)
      block.setLink('4DB', 'prev_entity', block.get('first_entity'))
      block.setLink('4DB', 'next_entity', block.ref('4DE'))
    }
  }
  for (const file of [
    'example_r13.dwg',
    'example_r14.dwg',
    'example_2000.dwg'
  ]) {
    for (const [name, damage] of Object.entries(damages)) {
      const handles = await readBlock(file, dimension, damage)
      assert.deepEqual(
        picture.filter(h => !handles.includes(h)),
        [],
        `${file}: ${name}`
      )
    }
  }
})

test('layouts leave out unlisted entities when their list is complete', async () => {
  for (const name of ['*Model_Space', '*Paper_Space', '*PAPER_SPACE1']) {
    const list = await readBlock('example_2018.dwg', symbol, block => {
      block.rename(name)
      shortenList(block)
    })
    assert.deepEqual(list, [circle], name)
    const chain = await readBlock('example_r14.dwg', dimension, block => {
      block.rename(name)
      shortenChain(block)
    })
    assert.deepEqual(chain, picture.slice(1, -1), name)

    const empty = await readBlock('example_2018.dwg', symbol, block => {
      block.rename(name)
      block.set('num_owned', 0)
    })
    assert.equal(empty.length, 13, name)
    const broken = await readBlock('example_2000.dwg', dimension, block => {
      block.rename(name)
      block.set('first_entity', 0)
      block.set('last_entity', 0)
    })
    assert.deepEqual(broken, picture, name)
  }
})

test('R13-R2000: keeps ATTDEF, which get_next_owned_entity skips', async () => {
  for (const file of [
    'example_r13.dwg',
    'example_r14.dwg',
    'example_2000.dwg'
  ]) {
    // 1F is *Model_Space. Rename it, so that the chain is used.
    const handles = await readBlock(file, '1F', block => block.rename('X'))
    assert.ok(handles.includes('178') && handles.includes('185'), file)
  }
})

test('DXF: recovers entities that are not in the list', async () => {
  const dxf = await readBlock('example_2018.dxf', symbol, shortenList)
  assert.equal(dxf.length, 13)
})
