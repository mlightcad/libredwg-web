import { DwgPoint2D, DwgPoint3D } from '../common.js'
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

/**
 * Annotative MTEXT context (`ACDB_MTEXTOBJECTCONTEXTDATA_CLASS`).
 */
export interface DwgMTextObjectContextDataObject
  extends DwgAnnotScaleObjectContextDataObject {
  /**
   * Attachment point (DXF group 70).
   */
  attachmentPoint: number
  /**
   * Text X axis direction at this scale (DXF group 10).
   */
  xAxisDirection: DwgPoint3D
  /**
   * Insertion point at this scale (DXF group 11).
   */
  insertionPoint: DwgPoint3D
  /**
   * Reference rectangle width (DXF group 40).
   */
  rectWidth: number
  /**
   * Reference rectangle height (DXF group 41).
   */
  rectHeight: number
  /**
   * Extents width (DXF group 42).
   */
  extentsWidth: number
  /**
   * Extents height (DXF group 43).
   */
  extentsHeight: number
  /**
   * Column type (DXF group 71): 0 none, 1 static, 2 dynamic.
   */
  columnType: number
  /**
   * Column count (DXF group 72). Only meaningful when `columnType` is set.
   */
  columnCount: number
  /**
   * Column width (DXF group 44).
   */
  columnWidth: number
  /**
   * Column gutter (DXF group 45).
   */
  columnGutter: number
  /**
   * Whether the column height is automatic (DXF group 73).
   */
  columnAutoHeight: boolean
  /**
   * Whether the column flow is reversed (DXF group 74).
   */
  columnFlowReversed: boolean
  /**
   * Column heights (DXF group 46). Only set for dynamic columns without
   * auto height.
   */
  columnHeights: number[]
}

/**
 * Annotative TEXT / ATTRIB / ATTDEF context
 * (`ACDB_TEXTOBJECTCONTEXTDATA_CLASS`).
 */
export interface DwgTextObjectContextDataObject
  extends DwgAnnotScaleObjectContextDataObject {
  /**
   * Horizontal alignment (DXF group 70).
   */
  horizontalMode: number
  /**
   * Rotation angle in radians (DXF group 50).
   */
  rotation: number
  /**
   * Insertion point at this scale (DXF group 10).
   */
  insertionPoint: DwgPoint2D
  /**
   * Alignment point at this scale (DXF group 11).
   */
  alignmentPoint: DwgPoint2D
}

/**
 * Annotative INSERT context (`ACDB_BLKREFOBJECTCONTEXTDATA_CLASS`).
 */
export interface DwgBlkRefObjectContextDataObject
  extends DwgAnnotScaleObjectContextDataObject {
  /**
   * Rotation angle in radians (DXF group 50).
   */
  rotation: number
  /**
   * Insertion point at this scale (DXF group 10).
   */
  insertionPoint: DwgPoint3D
  /**
   * Scale factors at this scale (DXF groups 41-43).
   */
  scaleFactor: DwgPoint3D
}

/**
 * Common fields of annotative dimension contexts
 * (`AcDbDimensionObjectContextData`).
 */
export interface DwgDimensionObjectContextDataObject
  extends DwgAnnotScaleObjectContextDataObject {
  /**
   * Handle of the dimension block at this scale (DXF group 2 by name).
   */
  blockHandle: string
  /**
   * Flag (DXF group 293).
   */
  flag293: boolean
  /**
   * Text location (DXF group 10).
   */
  textPosition: DwgPoint2D
  /**
   * Whether the text location is the default one (DXF group 294).
   */
  isDefaultTextPosition: boolean
  /**
   * Text rotation (DXF group 140).
   */
  textRotation: number
  /**
   * DIMTOFL override (DXF group 298).
   */
  dimtofl: boolean
  /**
   * DIMSOXD override (DXF group 291).
   */
  dimsoxd: boolean
  /**
   * DIMATFIT override (DXF group 70).
   */
  dimatfit: number
  /**
   * DIMTIX override (DXF group 292).
   */
  dimtix: boolean
  /**
   * DIMTMOVE override (DXF group 71).
   */
  dimtmove: number
  /**
   * Override code (DXF group 280).
   */
  overrideCode: number
  /**
   * Whether the second arrow exists (DXF group 295).
   */
  hasArrow2: boolean
  /**
   * Whether the second arrow is flipped (DXF group 296).
   */
  flipArrow2: boolean
  /**
   * Whether the first arrow is flipped (DXF group 297).
   */
  flipArrow1: boolean
}

/**
 * Annotative aligned / linear dimension context
 * (`ACDB_ALDIMOBJECTCONTEXTDATA_CLASS`).
 */
export interface DwgAlDimObjectContextDataObject
  extends DwgDimensionObjectContextDataObject {
  /**
   * Dimension line point at this scale (DXF group 11).
   */
  dimensionLinePoint: DwgPoint3D
}
