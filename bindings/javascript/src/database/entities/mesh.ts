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
   * many indices into the vertex array. Consumers must not assume this is
   * well formed; the converter counts malformed lists in the conversion stats
   * (`invalidMeshCount`) but still returns the entity.
   */
  faces: Uint32Array
}
