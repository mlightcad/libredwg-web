import { DwgCommonObject } from './common.js'

export interface DwgSortentsTableEntry {
  /**
   * Soft-pointer handle to the entity in the block record (DXF group 331).
   */
  entityHandle: string
  /**
   * Sort handle determining draw order position (DXF group 5).
   */
  sortHandle: string
}

export interface DwgSortentsTableObject extends DwgCommonObject {
  /**
   * Soft-pointer handle to the owning BLOCK_RECORD (DXF group 330).
   */
  blockOwnerHandle: string
  /**
   * Entity-to-sort-handle mappings in table order.
   */
  ents: DwgSortentsTableEntry[]
}
