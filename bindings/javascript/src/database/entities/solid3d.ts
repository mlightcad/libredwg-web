import { DwgEntity } from './entity.js'

/** ACIS modeler data shared by 3DSOLID and REGION entities. */
export interface DwgModelerGeometryEntity extends DwgEntity {
  /**
   * Modeler format version: 1 for legacy SAT, 2 or later for binary SAB.
   */
  version?: number
  /**
   * SAT cache flag (group 290, R2013+)
   */
  satCache?: number
  /**
   * GUID string (group 2, R2013+)
   */
  guid?: string
  /**
   * Proprietary ACIS/SAT data
   */
  data?: string
  /**
   * Binary SAB data, copied from the DWG's WebAssembly memory.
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
