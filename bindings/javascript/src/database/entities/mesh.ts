import { DwgEntity } from './entity.js'

/**
 * Subdivision mesh entity (MESH). Only the level-0 control mesh is stored.
 */
export interface DwgMeshEntity extends DwgEntity {
  type: 'MESH'
  /**
   * Subdivision level (group 91)
   */
  subdivisionLevel: number
  /**
   * Control mesh vertices as a flat array of x, y, z values.
   */
  vertices: Float64Array
  /**
   * Face list (group 90). For each face, the vertex count followed by that
   * many indices into the vertex array.
   */
  faces: Uint32Array
}
