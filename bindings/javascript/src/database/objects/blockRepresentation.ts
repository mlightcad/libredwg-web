import { DwgCommonObject } from './common.js'

/**
 * Link from a changed dynamic block INSERT to its original block
 * (`ACDB_BLOCKREPRESENTATION_DATA`). Such an INSERT refers to an anonymous
 * block, usually `*U…` or `*B…`; this object is stored in its extension
 * dictionary under `AcDbBlockRepresentation` / `AcDbRepData`.
 */
export interface DwgBlockRepresentationObject extends DwgCommonObject {
  /** Flag (DXF group 70). */
  flag: number
  /**
   * Handle of the BLOCK_RECORD of the original dynamic block (DXF group 340).
   */
  blockHandle: string
}
