import { DwgClass } from './classes/index.js'
import { DwgEntity } from './entities/index.js'
import { DwgHeader } from './header/index.js'
import {
  DwgAlDimObjectContextDataObject,
  DwgAssocActionObject,
  DwgAssocArrayActionBodyObject,
  DwgAssocDependencyObject,
  DwgAssocEdgeActionParamObject,
  DwgAssocNetworkObject,
  DwgAssocVertexActionParamObject,
  DwgBlkRefObjectContextDataObject,
  DwgBlockRepresentationObject,
  DwgDictionaryObject,
  DwgDictionaryVarObject,
  DwgFcfObjectContextDataObject,
  DwgGroupObject,
  DwgImageDefObject,
  DwgLayerFilterObject,
  DwgLayerIndexObject,
  DwgLayoutObject,
  DwgLeaderObjectContextDataObject,
  DwgMLeaderStyleObject,
  DwgMTextObjectContextDataObject,
  DwgScaleObject,
  DwgSortentsTableObject,
  DwgSpatialFilterObject,
  DwgTextObjectContextDataObject,
  DwgXRecordObject
} from './objects/index.js'
import {
  DwgAppIdEntry,
  DwgBlockRecordTableEntry,
  DwgDimStyleTableEntry,
  DwgLayerTableEntry,
  DwgLTypeTableEntry,
  DwgStyleTableEntry,
  DwgTable,
  DwgVPortTableEntry
} from './tables/index.js'

export interface DwgDatabase {
  tables: {
    APPID: DwgTable<DwgAppIdEntry>
    BLOCK_RECORD: DwgTable<DwgBlockRecordTableEntry>
    DIMSTYLE: DwgTable<DwgDimStyleTableEntry>
    LAYER: DwgTable<DwgLayerTableEntry>
    LTYPE: DwgTable<DwgLTypeTableEntry>
    STYLE: DwgTable<DwgStyleTableEntry>
    VPORT: DwgTable<DwgVPortTableEntry>
  }
  objects: {
    /**
     * Annotative aligned / linear dimension contexts
     * (ACDB_ALDIMOBJECTCONTEXTDATA_CLASS).
     */
    ALDIMOBJECTCONTEXTDATA?: DwgAlDimObjectContextDataObject[]
    /** Associative networks (ACDBASSOCNETWORK). */
    ASSOCNETWORK: DwgAssocNetworkObject[]
    /** Associative actions (ACDBASSOCACTION). */
    ASSOCACTION: DwgAssocActionObject[]
    /** Associative dependencies (ACDBASSOCDEPENDENCY). */
    ASSOCDEPENDENCY: DwgAssocDependencyObject[]
    /** Associative array action bodies (ACDBASSOCARRAYACTIONBODY). */
    ASSOCARRAYACTIONBODY: DwgAssocArrayActionBodyObject[]
    /** Point action parameters (ACDBASSOCVERTEXACTIONPARAM). */
    ASSOCVERTEXACTIONPARAM: DwgAssocVertexActionParamObject[]
    /** Edge action parameters (ACDBASSOCEDGEACTIONPARAM). */
    ASSOCEDGEACTIONPARAM: DwgAssocEdgeActionParamObject[]
    /** Annotative INSERT contexts (ACDB_BLKREFOBJECTCONTEXTDATA_CLASS). */
    BLKREFOBJECTCONTEXTDATA?: DwgBlkRefObjectContextDataObject[]
    /**
     * Links from changed dynamic block INSERTs to their original blocks
     * (ACDB_BLOCKREPRESENTATION_DATA).
     */
    BLOCKREPRESENTATION?: DwgBlockRepresentationObject[]
    DICTIONARY: DwgDictionaryObject[]
    /** Variables stored in the AcDbVariableDictionary dictionary. */
    DICTIONARYVAR?: DwgDictionaryVarObject[]
    /** Annotative TOLERANCE contexts (ACDB_FCFOBJECTCONTEXTDATA_CLASS). */
    FCFOBJECTCONTEXTDATA?: DwgFcfObjectContextDataObject[]
    GROUP: DwgGroupObject[]
    IMAGEDEF: DwgImageDefObject[]
    LAYER_FILTER: DwgLayerFilterObject[]
    LAYER_INDEX: DwgLayerIndexObject[]
    LAYOUT: DwgLayoutObject[]
    /** Annotative LEADER contexts (ACDB_LEADEROBJECTCONTEXTDATA_CLASS). */
    LEADEROBJECTCONTEXTDATA?: DwgLeaderObjectContextDataObject[]
    MLEADERSTYLE: DwgMLeaderStyleObject[]
    /** Annotative MTEXT contexts (ACDB_MTEXTOBJECTCONTEXTDATA_CLASS). */
    MTEXTOBJECTCONTEXTDATA?: DwgMTextObjectContextDataObject[]
    /** Annotation scales (ACAD_SCALELIST entries). */
    SCALE?: DwgScaleObject[]
    SORTENTSTABLE: DwgSortentsTableObject[]
    SPATIAL_FILTER: DwgSpatialFilterObject[]
    /** Annotative TEXT contexts (ACDB_TEXTOBJECTCONTEXTDATA_CLASS). */
    TEXTOBJECTCONTEXTDATA?: DwgTextObjectContextDataObject[]
    XRECORD: DwgXRecordObject[]
  }
  thumbnailImage?: Uint8Array
  header: DwgHeader
  /**
   * All of entities in the model space.
   */
  entities: DwgEntity[]
  classes: DwgClass[]
}
