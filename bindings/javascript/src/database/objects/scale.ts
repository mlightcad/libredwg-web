import { DwgCommonObject } from './common.js'

/**
 * DWG SCALE object fields (AcDbScale). Entries of the `ACAD_SCALELIST`
 * dictionary; annotation contexts reference them by handle.
 */
export interface DwgScaleObject extends DwgCommonObject {
  /** Flag (DXF group 70); bit 1 marks a temporary scale. */
  flag: number
  /** Scale name such as `1:1` or `2:1` (DXF group 300). */
  name: string
  /** Paper units (DXF group 140). */
  paperUnits: number
  /** Drawing units (DXF group 141). */
  drawingUnits: number
  /** Whether this is a unit scale (DXF group 290). */
  isUnitScale: boolean
}
