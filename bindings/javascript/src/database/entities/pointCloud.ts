import { DwgPoint3D } from '../common.js'
import { DwgEntity } from './entity.js'

/**
 * Legacy AutoCAD point cloud entity (`POINTCLOUD` / `AcDbPointCloud`).
 *
 * Extents are expressed in the entity UCS; convert to WCS with
 * `ucsOrigin + u * ucsXDirection + v * ucsYDirection + w * ucsZDirection`.
 */
export interface DwgPointCloudEntity extends DwgEntity {
  type: 'POINTCLOUD'
  classVersion?: number
  origin: DwgPoint3D
  savedFilename: string
  sourceFileCount?: number
  sourceFiles?: string[]
  extentsMin: DwgPoint3D
  extentsMax: DwgPoint3D
  pointCount?: number | string
  ucsName?: string
  ucsOrigin: DwgPoint3D
  ucsXDirection: DwgPoint3D
  ucsYDirection: DwgPoint3D
  ucsZDirection: DwgPoint3D
  pointCloudDefHandle?: string
  reactorHandle?: string
  showIntensity?: number | boolean
  intensityScheme?: number
  showClipping?: number | boolean
  clippingCount?: number
}
