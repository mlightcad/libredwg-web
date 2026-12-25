import { DwgPoint3D } from '../common.js'
import { DwgCommonObject } from './common.js'

/**
 * Per-annotation-scale representation of an annotative object
 * (`AcDbAnnotScaleObjectContextData`). Stored in the owner's extension
 * dictionary under `AcDbContextDataManager` / `ACDB_ANNOTATIONSCALES`.
 */
export interface DwgAnnotScaleObjectContextDataObject extends DwgCommonObject {
  /**
   * Class version (DXF group 70).
   */
  classVersion: number
  /**
   * Whether this is the default representation (DXF group 290).
   */
  isDefault: boolean
  /**
   * Handle of the SCALE object this representation belongs to (DXF group 340).
   */
  scaleHandle: string
}

/**
 * Annotative TOLERANCE (feature control frame) context
 * (`ACDB_FCFOBJECTCONTEXTDATA_CLASS`).
 */
export interface DwgFcfObjectContextDataObject
  extends DwgAnnotScaleObjectContextDataObject {
  /**
   * Frame insertion point at this scale (DXF group 10).
   */
  location: DwgPoint3D
  /**
   * Frame X direction at this scale (DXF group 11).
   */
  horizontalDirection: DwgPoint3D
}

/**
 * Annotative LEADER context (`ACDB_LEADEROBJECTCONTEXTDATA_CLASS`).
 */
export interface DwgLeaderObjectContextDataObject
  extends DwgAnnotScaleObjectContextDataObject {
  /**
   * Leader vertices at this scale (DXF group 10).
   */
  points: DwgPoint3D[]
  /**
   * Flag (DXF group 290).
   */
  flag290: boolean
  /**
   * Leader X direction at this scale (DXF group 11).
   */
  xDirection: DwgPoint3D
  /**
   * Offset from the annotation block insertion point (DXF group 12).
   */
  insertionPointOffset: DwgPoint3D
  /**
   * Projected end point (DXF group 13).
   */
  endPointProjection: DwgPoint3D
}
