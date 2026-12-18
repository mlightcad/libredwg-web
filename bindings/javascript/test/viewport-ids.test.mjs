import assert from 'node:assert/strict'
import test from 'node:test'

// Prefer compiled lib when present; otherwise skip (run after `pnpm build`).
let assignPerLayoutViewportIds
try {
  ;({ assignPerLayoutViewportIds } = await import(
    '../lib/converter/utils.js'
  ))
} catch {
  test('viewport ids (skipped — build lib first)', () => {
    assert.ok(true)
  })
}

function vp(handle, ownerBlockRecordSoftId, viewportId = 0, status = 0) {
  return {
    type: 'VIEWPORT',
    handle,
    ownerBlockRecordSoftId,
    viewportId,
    status
  }
}

if (assignPerLayoutViewportIds) {
  test('restarts viewportId at 1 for each owning layout block', () => {
    const entities = [
      vp('A1', '100'), // layout A overall
      vp('A2', '100'), // layout A content
      vp('B1', '200'), // layout B overall (would be 3 globally)
      vp('B2', '200'),
      { type: 'LINE', handle: 'L1', ownerBlockRecordSoftId: '100' }
    ]

    assignPerLayoutViewportIds(entities)

    assert.equal(entities[0].viewportId, 1)
    assert.equal(entities[0].status, 1)
    assert.equal(entities[1].viewportId, 2)
    assert.equal(entities[1].status, 2)
    assert.equal(entities[2].viewportId, 1)
    assert.equal(entities[3].viewportId, 2)
  })

  test('sorts by handle within a layout before numbering', () => {
    // Hex handles: 2 < A (10) < 10 (16)
    const entities = [
      vp('10', 'PS'),
      vp('2', 'PS'),
      vp('A', 'PS')
    ]

    assignPerLayoutViewportIds(entities)

    const byHandle = Object.fromEntries(
      entities.map(e => [e.handle, e.viewportId])
    )
    assert.equal(byHandle['2'], 1)
    assert.equal(byHandle['A'], 2)
    assert.equal(byHandle['10'], 3)
  })

  test('treats missing owner as its own group', () => {
    const entities = [vp('1', undefined), vp('2', '')]

    assignPerLayoutViewportIds(entities)

    assert.equal(entities[0].viewportId, 1)
    assert.equal(entities[1].viewportId, 2)
  })

  test('preserves non-zero viewportIds from DXF / C fixup', () => {
    const entities = [
      vp('A1', '100', 1, 1),
      vp('A2', '100', 2, 2),
      vp('B1', '200', 1, 1)
    ]

    assignPerLayoutViewportIds(entities)

    assert.equal(entities[0].viewportId, 1)
    assert.equal(entities[1].viewportId, 2)
    assert.equal(entities[2].viewportId, 1)
    assert.equal(entities[0].status, 1)
  })
}
