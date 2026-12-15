import { DwgEntity } from './entity.js'

/** ACIS modeler data shared by 3DSOLID, REGION, and SURFACE entities. */
export interface DwgModelerGeometryEntity extends DwgEntity {
  /**
   * Modeler format version: 1 for legacy SAT, 2 or later for binary SAB.
   */
  version?: number
  /**
   * SAT cache flag (group 290, R2013+). Reflects the on-disk flag only;
   * use `sabBytes` / `data` for geometry payload.
   */
  satCache?: number
  /**
   * GUID string (group 2, R2013+)
   */
  guid?: string
  /**
   * Legacy text ACIS/SAT data (modeler version 1).
   */
  data?: string
  /**
   * Binary SAB data (modeler version 2+), owned copy from WASM memory.
   */
  sabBytes?: Uint8Array
  /**
   * Soft-owner ID/handle to history object
   */
  historyObjectSoftId?: string
}

export interface DwgSolid3dEntity extends DwgModelerGeometryEntity {
  /** Entity type. */
  type: '3DSOLID'
  /** DXF subclass marker. */
  subclassMarker: 'AcDb3dSolid'
}

export interface DwgRegionEntity extends DwgModelerGeometryEntity {
  /** Entity type. */
  type: 'REGION'
  /** DXF subclass marker. */
  subclassMarker: 'AcDbModelerGeometry'
}

/** Generic ACIS SURFACE entity. */
export interface DwgSurfaceEntity extends DwgModelerGeometryEntity {
  /** Entity type. */
  type: 'SURFACE'
  /** DXF subclass marker. */
  subclassMarker: 'AcDbSurface'
  /** Number of U isolines (DXF group 71), when present. */
  uIsolineDensity?: number
  /** Number of V isolines (DXF group 72), when present. */
  vIsolineDensity?: number
}
