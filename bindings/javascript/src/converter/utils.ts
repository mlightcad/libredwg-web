import type { DwgEntity, DwgViewportEntity } from '../database/index.js'

const MODEL_SPACE = '*MODEL_SPACE'
const MODEL_SPACE_PREFIX = '*PAPER_SPACE'

export const isModelSpace = (name: string) => {
  return name && name.toUpperCase() == MODEL_SPACE
}

export const isPaperSpace = (name: string) => {
  return name && name.toUpperCase().startsWith(MODEL_SPACE_PREFIX)
}

/**
 * Picks new names for block records whose anonymous name (`*U12`, `*D`) is
 * already taken by an earlier record. A DWG refers to blocks by handle, so two
 * different blocks can share an anonymous name, but DwgDatabase refers to them
 * by name.
 *
 * As LibreDWG does for pre-R13 files, a repeat gets the number after the
 * highest one used with the same letter. All other names are left alone.
 *
 * @param blocks - Block names in file order, keyed by block record.
 * @returns New names, only for the records that need one.
 */
export function renameRepeatedAnonymousBlocks<T>(
  blocks: Map<T, string>
): Map<T, string> {
  const used = new Set<string>()
  const highest = new Map<string, number>()
  const repeats: { block: T; letter: string }[] = []
  blocks.forEach((name, block) => {
    // Consumers compare block names trimmed and case-insensitively.
    const key = (name ?? '').trim().toUpperCase()
    const match = /^\*([A-Z])(\d*)$/.exec(key)
    if (match) {
      const letter = match[1]
      const number = Number(match[2])
      // Do not count on from absurd numbers, a double would lose precision.
      if (number <= 0xffffffff) {
        highest.set(letter, Math.max(highest.get(letter) ?? 0, number))
      }
      if (used.has(key)) repeats.push({ block, letter })
    }
    used.add(key)
  })

  const renamed = new Map<T, string>()
  repeats.forEach(({ block, letter }) => {
    let number = (highest.get(letter) ?? 0) + 1
    while (used.has(`*${letter}${number}`)) number++
    highest.set(letter, number)
    renamed.set(block, `*${letter}${number}`)
  })
  return renamed
}

/**
 * Invent DXF group 69 (`viewportId`) per owning layout / paper-space block.
 *
 * R13+ DWG does not store 68/69. Mirror LibreDWG DXF export (GH #1406): restart
 * 1..N within each `ownerBlockRecordSoftId`. Do **not** number globally by
 * handle across layouts — that makes a secondary layout's overall viewport
 * land on 3+ instead of AutoCAD's per-layout ID 1.
 *
 * Groups that already have any non-zero `viewportId` (e.g. DXF import) are
 * left alone. When inventing, `status` (DXF 68) is kept in sync with
 * `viewportId` (DXF 69).
 */
export function assignPerLayoutViewportIds(entities: DwgEntity[]): void {
  const byOwner = new Map<string, DwgViewportEntity[]>()
  for (const entity of entities) {
    if (entity.type !== 'VIEWPORT') continue
    const viewport = entity as DwgViewportEntity
    const owner = viewport.ownerBlockRecordSoftId ?? ''
    let group = byOwner.get(owner)
    if (!group) {
      group = []
      byOwner.set(owner, group)
    }
    group.push(viewport)
  }

  for (const group of byOwner.values()) {
    // Preserve file-provided IDs (DXF); only invent for R13+ DWG zeros.
    if (group.some(vp => (vp.viewportId ?? 0) > 0)) continue

    group.sort((a, b) => {
      const handleA = parseInt(a.handle, 16)
      const handleB = parseInt(b.handle, 16)
      if (Number.isNaN(handleA) || Number.isNaN(handleB)) {
        return a.handle.localeCompare(b.handle)
      }
      return handleA - handleB
    })
    group.forEach((viewport, index) => {
      const id = index + 1
      viewport.viewportId = id
      // DXF export writes 68 and 69 as the same invented value.
      viewport.status = id
    })
  }
}

export const idToString = (id: number | bigint) => {
  return id.toString(16).toUpperCase()
}

export const uint8ArrayToHexString = (bytes: Uint8Array): string => {
  const hexChars: string[] = new Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) {
    hexChars[i] = bytes[i].toString(16).toUpperCase().padStart(2, '0')
  }
  return hexChars.join('')
}

/**
 * OLE2FRAME binary payloads begin with a 0x80-byte Autodesk header, then an
 * MS-CFB compound document. Corner points for DXF groups 10/11 are stored in
 * that header (also decoded by `dwg_decode_ole2`).
 *
 * Layout after a 2-byte unknown prefix (`0x80 0x55` in common files):
 * four WCS corners as little-endian 3D doubles (upper-left, upper-right,
 * lower-right, lower-left). DXF group codes 10/11 store the first and third.
 */
export const decodeOle2FrameCornersFromData = (
  data: Uint8Array
): { upperLeft: { x: number; y: number; z: number }; lowerRight: { x: number; y: number; z: number } } | null => {
  // 2-byte prefix + 4 corners * 3 doubles * 8 bytes = 98 bytes
  if (!data || data.length < 98) {
    return null
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const readPoint = (offset: number) => ({
    x: view.getFloat64(offset, true),
    y: view.getFloat64(offset + 8, true),
    z: view.getFloat64(offset + 16, true)
  })
  const upperLeft = readPoint(2)
  const lowerRight = readPoint(2 + 48)
  if (![upperLeft.x, upperLeft.y, upperLeft.z, lowerRight.x, lowerRight.y, lowerRight.z].every(Number.isFinite)) {
    return null
  }
  return { upperLeft, lowerRight }
}
