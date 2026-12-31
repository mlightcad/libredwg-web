import { DwgCommonObject } from './common.js'

/**
 * Value of a drawing variable such as CANNOSCALE or XCLIPFRAME (DICTIONARYVAR).
 * These objects do not know the name of the variable. It is their key in the
 * `AcDbVariableDictionary` dictionary.
 */
export interface DwgDictionaryVarObject extends DwgCommonObject {
  /** Object schema number (DXF group 280), usually 0. */
  schema: number
  /** Value as text (DXF group 1), for example `1:50` or `2`. */
  value: string
}
