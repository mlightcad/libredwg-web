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
   * - 32: Chord knot parameterization
   * - 64: Square root chord knot parameterization
   * - 128: Uniform knot parameterization
   * - 256: Custom knot parameterization
   * - 512: Show control vertex frame
   * - 1024: Defined by fit points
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
