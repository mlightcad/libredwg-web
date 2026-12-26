import { DwgPoint3D } from '../common.js'
import { DwgEntity } from './entity.js'

export interface DwgSplineEntity extends DwgEntity {
  type: 'SPLINE'
  normal?: DwgPoint3D
  /**
   * Spline flag (bit-coded), as in DXF group 70:
   * - 1: Closed spline
   * - 2: Periodic spline
   * - 4: Rational spline
   * - 8: Planar
   * - 16: Linear (planar bit is also set)
   *
   * Splines created from fit points also have bits 32 and 1024, which the DXF
   * reference does not list.
   */
  flag: number
  degree: number
  numberOfKnots: number
  numberOfControlPoints: number
  numberOfFitPoints: number
  knotTolerance: number
  controlTolerance: number
  fitTolerance: number
  startTangent?: DwgPoint3D
  endTangent?: DwgPoint3D
  knots: number[]
  weights?: number[]
  controlPoints: DwgPoint3D[]
  fitPoints: DwgPoint3D[]
}
