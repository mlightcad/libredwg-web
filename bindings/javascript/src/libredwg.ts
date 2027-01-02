import { MainModule } from '../wasm/libredwg-web.js'
import createModule from '../wasm/libredwg-web.js'
import { LibreDwgConverter } from './converter/index.js'
import {
  decodeUnicodeEscapes,
  DwgCodePage,
  dwgCodePageToEncoding,
  DwgDatabase,
  DwgGradientColor,
  DwgPoint2D,
  DwgPoint3D,
  DwgPoint4D,
  DwgVersion,
  dwgVersionInvalid,
  dwgVersions,
  DwgXData
} from './database/index.js'
import { SvgConverter } from './svg/index.js'
import {
  Dwg_Array_Ptr,
  Dwg_Class,
  Dwg_Color,
  Dwg_Data_Ptr,
  Dwg_Entity_BLOCK,
  Dwg_Entity_IMAGE_Ptr,
  Dwg_Entity_LWPOLYLINE_Ptr,
  Dwg_Entity_MTEXT_Ptr,
  Dwg_Entity_OLE2FRAME_Ptr,
  Dwg_Entity_OLEFRAME_Ptr,
  Dwg_Entity_POINTCLOUD_Ptr,
  Dwg_Entity_POLYLINE_2D_Ptr,
  Dwg_Entity_POLYLINE_3D_Ptr,
  Dwg_Entity_PROXY_ENTITY_Ptr,
  Dwg_Entity_TEXT_Ptr,
  Dwg_Entity_VERTEX_2D,
  Dwg_Entity_VERTEX_3D,
  Dwg_Error,
  Dwg_Field_Value,
  Dwg_File_Type,
  Dwg_Handle,
  Dwg_HATCH_DefLine,
  Dwg_HATCH_Path,
  Dwg_LTYPE_Dash,
  Dwg_MLINE_Vertex,
  Dwg_Object_BLOCK_HEADER_Ptr,
  Dwg_Object_BLOCK_Ptr,
  Dwg_Object_DIMSTYLE_Ptr,
  Dwg_Object_Entity_Ptr,
  Dwg_Object_Entity_TIO_Ptr,
  Dwg_Object_Generic_Ptr,
  Dwg_Object_IMAGEDEF_Ptr,
  Dwg_Object_LAYER_Ptr,
  Dwg_Object_LTYPE_Ptr,
  Dwg_Object_Object_Ptr,
  Dwg_Object_Object_TIO_Ptr,
  Dwg_Object_Ptr,
  Dwg_Object_Ref,
  Dwg_Object_Ref_Ptr,
  Dwg_Object_STYLE_Ptr,
  Dwg_Object_Type,
  Dwg_Object_VERTEX_2D_Ptr,
  Dwg_Object_VERTEX_3D_Ptr,
  Dwg_Object_VPORT_Ptr,
  Dwg_TABLE_Cell
} from './types/index.js'

export { createModule }

export type LibreDwgEx = LibreDwg & MainModule

/**
 * Options for {@link LibreDwg.convert} and {@link LibreDwg.convertEx}.
 */
export interface DwgConvertOptions {
  /**
   * Convert model-space and paper-space entities immediately, and convert
   * every other block the first time its `entities` array is read.
   *
   * The database then depends on `Dwg_Data` until those blocks are read, so
   * keep the drawing alive until then. `dwg_free` converts any remaining
   * lazy blocks before releasing native memory. Serializing the database
   * (`JSON.stringify`, `postMessage`) also reads every block.
   */
  lazyBlocks?: boolean
}

/** Dwg_Version_Type index of R_2007; mirrors include/dwg.h / IS_FROM_TU_DWG. */
const DWG_VERSION_R2007 = dwgVersions.findIndex(v => v.type === 'r2007')

export enum DwgThumbnailImageType {
  BMP = 2,
  WMF = 3,
  PNG = 6
}

export interface DwgThumbnail {
  data: Uint8Array
  type: DwgThumbnailImageType
}

export class LibreDwg {
  static instance: LibreDwgEx

  private wasmInstance!: MainModule
  private decoder?: TextDecoder
  /**
   * Dwg_Data currently being converted. Passed into subclass dynapi reads so
   * BITCODE_T can distinguish R2007+ UCS-2 from code-page / DXF TV strings.
   */
  private activeDwg: Dwg_Data_Ptr = 0
  /**
   * Converters that still own deferred block entities for a live `Dwg_Data`.
   * Kept until those blocks are materialized or the drawing is freed.
   */
  private lazyConverters = new Map<Dwg_Data_Ptr, LibreDwgConverter[]>()

  private constructor(wasmInstance: MainModule) {
    this.wasmInstance = wasmInstance
    return new Proxy(this, {
      get: (target, prop, receiver) => {
        if (prop in target) {
          return Reflect.get(target, prop, receiver)
        }
        // Delegate to the wasmInstance for WebAssembly methods
        return Reflect.get(target.wasmInstance, prop, receiver)
      }
    })
  }

  /**
   * Reads a DWG or DXF file into a native `Dwg_Data` pointer.
   *
   * DXF support requires a WASM build with write/DXF-import enabled
   * (`build:prepare` without `--disable-write`). ASCII DXF may be passed as a
   * UTF-8 string or as encoded bytes; binary DXF must be an `ArrayBuffer`.
   */
  dwg_read_data(fileContent: string | ArrayBuffer, fileType: number) {
    const bytes =
      typeof fileContent === 'string'
        ? new TextEncoder().encode(fileContent)
        : new Uint8Array(fileContent)

    if (fileType == Dwg_File_Type.DWG) {
      const fileName = 'tmp.dwg'
      try {
        this.wasmInstance.FS.writeFile(fileName, bytes)
        const result = this.wasmInstance.dwg_read_file(fileName)
        if (result.error & Dwg_Error.OUTOFMEM) {
          this.wasmInstance.dwg_abandon(result.data)
          throw new Error(
            'Failed to decode DWG: out of WASM memory. Rebuild with pnpm build:wasm (INITIAL_MEMORY=1GB) or use a smaller file.'
          )
        }
        if (result.error != 0) {
          console.warn('Open dwg file with error code:', result.error)
        }
        return result.data as Dwg_Data_Ptr
      } finally {
        if (this.wasmInstance.FS.analyzePath(fileName, false).exists) {
          this.wasmInstance.FS.unlink(fileName)
        }
      }
    } else if (fileType == Dwg_File_Type.DXF) {
      const fileName = 'tmp.dxf'
      try {
        this.wasmInstance.FS.writeFile(fileName, bytes)
        const result = this.wasmInstance.dxf_read_file(fileName)
        if (result.error & Dwg_Error.OUTOFMEM) {
          this.wasmInstance.dwg_abandon(result.data)
          throw new Error(
            'Failed to decode DXF: out of WASM memory. Rebuild with pnpm build:wasm (INITIAL_MEMORY=1GB) or use a smaller file.'
          )
        }
        if (result.error != 0) {
          console.warn('Open dxf file with error code:', result.error)
        }
        if (!result.data) {
          return undefined
        }
        return result.data as Dwg_Data_Ptr
      } finally {
        if (this.wasmInstance.FS.analyzePath(fileName, false).exists) {
          this.wasmInstance.FS.unlink(fileName)
        }
      }
    }
  }

  /**
   * Converts DWG file content to DXF file content.
   * @param fileContent DWG file content.
   * @returns Returns DXF file content if conversion succeeds. Otherwise returns null.
   */
  dwg_write_dxf(fileContent: string | ArrayBuffer): Uint8Array | null {
    const inputFileName = 'tmp.dwg'
    const outputFileName = 'tmp.dxf'

    try {
      this.wasmInstance.FS.writeFile(
        inputFileName,
        new Uint8Array(fileContent as ArrayBuffer)
      )
      const error = this.wasmInstance.dwg_write_dxf(
        inputFileName,
        outputFileName
      )
      if (error != 0) {
        console.log('Convert dwg to dxf with error code: ', error)
        return null
      }
      return this.wasmInstance.FS.readFile(outputFileName) as Uint8Array
    } finally {
      if (this.wasmInstance.FS.analyzePath(inputFileName, false).exists) {
        this.wasmInstance.FS.unlink(inputFileName)
      }
      if (this.wasmInstance.FS.analyzePath(outputFileName, false).exists) {
        this.wasmInstance.FS.unlink(outputFileName)
      }
    }
  }

  /**
   * Gets the version of the dwg.
   * @param data Pointer to Dwg_Data instance.
   * @returns Return the version of the dwg
   */
  dwg_get_version_type(data: Dwg_Data_Ptr): DwgVersion {
    const version = this.wasmInstance.dwg_get_version_type(data)
    if (version < 0 || version >= dwgVersions.length) {
      return dwgVersionInvalid
    }
    return dwgVersions[version]
  }

  /**
   * Gets code page of the dwg.
   * @param data Pointer to Dwg_Data instance.
   * @returns Return code page of the dwg
   */
  dwg_get_codepage(data: Dwg_Data_Ptr): DwgCodePage {
    const codepage = this.wasmInstance.dwg_get_codepage(data)
    return codepage as DwgCodePage
  }

  /**
   * Extracts thumbnail image from dwg.
   * @param data Pointer to Dwg_Data instance.
   * @returns Return thumbnail image data
   */
  dwg_bmp(data: Dwg_Data_Ptr): DwgThumbnail | null {
    return this.wasmInstance.dwg_bmp(data)
  }

  /**
   * Returns the number of classes in dwg file.
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns the number of classes in dwg file.
   */
  dwg_get_num_classes(data: Dwg_Data_Ptr): number {
    return this.wasmInstance.dwg_get_num_classes(data)
  }

  /**
   * Returns the nth class in dwg file.
   * @param data Pointer to Dwg_Data instance.
   * @param index Index of the class
   * @returns Returns the nth class in dwg file.
   */
  dwg_get_class(data: Dwg_Data_Ptr, index: number): Dwg_Class {
    return this.wasmInstance.dwg_get_class(data, index)
  }

  /**
   * Converts Dwg_Data instance to DwgDatabase instance. By default the
   * DwgDatabase instance doesn't depend on Dwg_Data after conversion, so you
   * can call dwg_free to free memory occupied by Dwg_Data.
   *
   * With `{ lazyBlocks: true }`, only model space and paper space entities
   * are converted up front. Other blocks stay tied to Dwg_Data until
   * `entities` is first read, or until dwg_free converts the rest.
   * @param data Pointer to Dwg_Data instance.
   * @param options Conversion options. `lazyBlocks` is off by default.
   * @returns Returns the converted DwgDatabase.
   */
  convert(data: Dwg_Data_Ptr, options?: DwgConvertOptions) {
    return this.convertDatabase(data, options).database
  }

  /**
   * Converts Dwg_Data instance to DwgDatabase instance and returns conversion statistics.
   * By default the DwgDatabase instance doesn't depend on Dwg_Data after conversion,
   * so you can call dwg_free to free memory occupied by Dwg_Data.
   *
   * With `{ lazyBlocks: true }`, statistics only cover entities converted so
   * far. Keep Dwg_Data until remaining blocks are read or dwg_free runs.
   * @param data Pointer to Dwg_Data instance.
   * @param options Conversion options. `lazyBlocks` is off by default.
   * @returns Returns the converted DwgDatabase and conversion statistics.
   */
  convertEx(data: Dwg_Data_Ptr, options?: DwgConvertOptions) {
    const { database, converter } = this.convertDatabase(data, options)
    return {
      database,
      stats: converter.getConversionStats()
    }
  }

  private convertDatabase(data: Dwg_Data_Ptr, options?: DwgConvertOptions) {
    this.prepareStringDecoder(data)
    const converter = new LibreDwgConverter(this as unknown as LibreDwgEx)
    const database = converter.convert(data, options)
    if (converter.hasPendingLazyBlocks()) {
      const pending = this.lazyConverters.get(data)
      if (pending) pending.push(converter)
      else this.lazyConverters.set(data, [converter])
    }
    return { database, converter }
  }

  /**
   * Restores the string decoder and active drawing used by dynapi reads.
   * Lazy block conversion needs this after another drawing was converted.
   * @internal
   */
  activateDrawing(data: Dwg_Data_Ptr) {
    if (data && (this.activeDwg !== data || !this.decoder)) {
      this.prepareStringDecoder(data)
    }
  }

  /**
   * Configures {@link decoder} from the drawing code page and records the
   * active {@link Dwg_Data} for subclass dynapi string reads.
   *
   * R2007+ DXF stores strings as UTF-8 (DXF spec) even when `$DWGCODEPAGE`
   * still names a legacy ANSI page. R2007+ DWG uses UCS-2 (TU), so this
   * decoder is unused for those TV→TU paths.
   */
  private prepareStringDecoder(data: Dwg_Data_Ptr) {
    this.activeDwg = data
    // Match IS_FROM_TU_DWG: Dwg_Version_Type enum >= R_2007 (not $DWGCODEPAGE).
    const versionType = this.wasmInstance.dwg_get_version_type(data)
    const encoding =
      DWG_VERSION_R2007 >= 0 && versionType >= DWG_VERSION_R2007
        ? 'utf-8'
        : dwgCodePageToEncoding(this.dwg_get_codepage(data))
    this.decoder = new TextDecoder(encoding || 'utf-8')
  }

  /**
   * Converts DwgDatabase instance to svg string.
   * @param data DwgDatabase instance.
   * @returns Returns the converted svg string.
   */
  dwg_to_svg(data: DwgDatabase) {
    const converter = new SvgConverter()
    return converter.convert(data)
  }

  /**
   * Frees the whole DWG. all tables, sections, objects, ...
   * @param data Pointer to Dwg_Data instance.
   */
  dwg_free(data: Dwg_Data_Ptr) {
    if (!data) {
      return
    }
    try {
      const lazyConverters = this.lazyConverters.get(data)
      if (lazyConverters) {
        this.activateDrawing(data)
        for (const converter of lazyConverters) {
          converter.materializeAllLazyBlocks()
        }
      }
    } finally {
      this.lazyConverters.delete(data)
      if (data === this.activeDwg) {
        this.activeDwg = 0
        this.decoder = undefined
      }
      try {
        this.wasmInstance.dwg_free(data)
      } catch {
        try {
          this.wasmInstance.dwg_abandon(data)
        } catch {
          // best effort; wasm heap may already be corrupt
        }
      }
    }
  }

  /**
   * Frees the object (all three structs and its fields)
   * @group Dwg_Object Methods
   * @param ptr Pointer to one Dwg_Object instance.
   */
  dwg_free_object(obj_ptr: Dwg_Object_Ptr) {
    this.wasmInstance.dwg_free_object(obj_ptr)
  }

  /**
   * Gets an object by its handle.
   * @group Handle Conversion Methods
   * @param data Pointer to Dwg_Data instance.
   * @param ref_ptr Pointer to Dwg_Object_Ref instance.
   * @returns Returns the object whose handle is equal to the given handle.
   */
  dwg_ref_object(
    data: Dwg_Data_Ptr,
    ref_ptr: Dwg_Object_Ref_Ptr
  ): Dwg_Object_Ptr {
    return this.wasmInstance.dwg_ref_object(data, ref_ptr)
  }

  /**
   * Gets an object by its handle without warning message.
   * @group Handle Conversion Methods
   * @param data Pointer to Dwg_Data instance.
   * @param ref_ptr Pointer to Dwg_Object_Ref instance.
   * @returns Returns the object whose handle is equal to the given handle.
   */
  dwg_ref_object_silent(
    data: Dwg_Data_Ptr,
    ref_ptr: Dwg_Object_Ref_Ptr
  ): Dwg_Object_Ptr {
    return this.wasmInstance.dwg_ref_object_silent(data, ref_ptr)
  }

  /**
   * Gets an object given its handle and relative base object.
   * @group Handle Conversion Methods
   * @param data Pointer to Dwg_Data instance.
   * @param ref_ptr Pointer to Dwg_Object_Ref instance.
   * @param obj_ptr Pointer to the relative base object (Dwg_Object instance).
   * @returns Returns the object given its handle and relative base object.
   */
  dwg_ref_object_relative(
    data: Dwg_Data_Ptr,
    ref_ptr: Dwg_Object_Ref_Ptr,
    obj_ptr: Dwg_Object_Ptr
  ): Dwg_Object_Ptr {
    return this.wasmInstance.dwg_ref_object_relative(data, ref_ptr, obj_ptr)
  }

  /**
   * Resolves handle absref value to Dwg_Object instance.
   * @group Handle Conversion Methods
   * @param data Pointer to Dwg_Data instance.
   * @param absref Handle absref value.
   * @returns Returns the object with the given handle absref value.
   */
  dwg_resolve_handle(data: Dwg_Data_Ptr, absref: bigint): Dwg_Object_Ptr {
    return this.wasmInstance.dwg_resolve_handle(data, absref)
  }

  /**
   * Resolves handle absref value to Dwg_Object instance without warning message.
   * @group Handle Conversion Methods
   * @param data Pointer to Dwg_Data instance.
   * @param absref Handle absref value.
   * @returns Returns the object with the given handle absref value.
   */
  dwg_resolve_handle_silent(
    data: Dwg_Data_Ptr,
    absref: bigint
  ): Dwg_Object_Ptr {
    return this.wasmInstance.dwg_resolve_handle_silent(data, absref)
  }

  /**
   * Sets ref->absolute_ref from the specified obj for a subsequent dwg_resolve_handle
   * @group Handle Conversion Methods
   * @param ref_ptr Pointer to Dwg_Object_Ref instance.
   * @param obj_ptr Pointer to Dwg_Object instance.
   * @returns Returns 1 if set absref value correctly. Otherwise, return 0.
   */
  dwg_resolve_handleref(
    ref_ptr: Dwg_Object_Ref_Ptr,
    obj_ptr: Dwg_Object_Ptr
  ): number {
    return this.wasmInstance.dwg_resolve_handleref(ref_ptr, obj_ptr)
  }

  /**
   * Returns the absolute handle reference of one Dwg_Object_Ref instance.
   * @group Handle Conversion Methods
   * @returns Returns null when the reference or absolute_ref is absent.
   */
  dwg_ref_get_absref(ref_ptr: Dwg_Object_Ref_Ptr): number | null {
    if (!ref_ptr) return null
    const absref = this.wasmInstance.dwg_ref_get_absref(ref_ptr)
    return absref === 0 ? null : absref
  }

  /**
   * Returns the handle value of one Dwg_Object_Ref instance.
   * @group Handle Conversion Methods
   * @returns Returns null when the reference or handle value is absent.
   */
  dwg_ref_get_handle_value(ref_ptr: Dwg_Object_Ref_Ptr): bigint | null {
    if (!ref_ptr) return null
    const value = this.wasmInstance.dwg_ref_get_handle_value(ref_ptr)
    return value === 0n ? null : value
  }

  /**
   * Returns the absolute_ref of one Dwg_Object_Ref instance as bigint.
   * @group Handle Conversion Methods
   * @returns Returns null when the reference or absolute_ref is absent.
   */
  dwg_ref_get_handle_absolute_ref(
    ref_ptr: Dwg_Object_Ref_Ptr
  ): bigint | null {
    if (!ref_ptr) return null
    const value = this.wasmInstance.dwg_ref_get_handle_absolute_ref(ref_ptr)
    return value === 0n ? null : value
  }

  /**
   * Returns the handle value of one Dwg_Object instance.
   * @group Handle Conversion Methods
   * @returns Returns null when the object or handle value is absent.
   */
  dwg_obj_get_handle_value(obj_ptr: Dwg_Object_Ptr): bigint | null {
    if (!obj_ptr) return null
    const value = this.wasmInstance.dwg_obj_get_handle_value(obj_ptr)
    return value === 0n ? null : value
  }

  /**
   * Returns the absolute_ref of one Dwg_Object_Ref as uppercase hex handle id.
   * @group Handle Conversion Methods
   */
  dwg_ref_get_id(ref_ptr: Dwg_Object_Ref_Ptr): string | undefined {
    const absref = this.dwg_ref_get_absref(ref_ptr)
    return absref == null ? undefined : absref.toString(16).toUpperCase()
  }

  /**
   * Returns object (such as line type, layer name, dimension style, and etc.) name by its handle.
   * @group Handle Conversion Methods
   * @param ref_ptr Pointer to Dwg_Object_Ref instance.
   * @returns Returns object name by its handle.
   */
  dwg_ref_get_object_name(ref_ptr: Dwg_Object_Ref_Ptr): string {
    const wasmInstance = this.wasmInstance
    const obj = wasmInstance.dwg_ref_get_object(ref_ptr)
    const obj_tio = wasmInstance.dwg_object_to_object_tio(obj)
    const obj_name = this.dwg_dynapi_entity_data<string>(obj_tio, 'name')
    return obj_name
  }

  /**
   * Converts Dwg_Object_Object instance to Dwg_Object instance.
   * @group Object Conversion Methods
   * @param obj_ptr Pointer to Dwg_Object_Object instance.
   * @returns Returns one pointer to Dwg_Object instance.
   */
  dwg_obj_obj_to_object(obj_obj_ptr: Dwg_Object_Object_Ptr): Dwg_Object_Ptr {
    return this.wasmInstance.dwg_obj_obj_to_object(obj_obj_ptr)
  }

  /**
   * Converts Dwg_Object_* instance to Dwg_Object instance.
   * @group Object Conversion Methods
   * @param obj_generic_ptr Pointer to Dwg_Object_* instance.
   * @returns Returns one pointer to Dwg_Object instance.
   */
  dwg_obj_generic_to_object(
    obj_generic_ptr: Dwg_Object_Generic_Ptr
  ): Dwg_Object_Ptr {
    return this.wasmInstance.dwg_obj_generic_to_object(obj_generic_ptr)
  }

  /**
   * Converts Dwg_Object instance to Dwg_Object_Object instance.
   * @group Object Conversion Methods
   * @param obj_ptr Pointer to Dwg_Object instance.
   * @returns Returns one pointer to Dwg_Object_Object instance.
   */
  dwg_object_to_object(obj_ptr: Dwg_Object_Ptr): Dwg_Object_Object_Ptr {
    return this.wasmInstance.dwg_object_to_object(obj_ptr)
  }

  /**
   * Gets Dwg_Object_* instance (such as Dwg_Entity_LAYER, Dwg_Entity_STYLE, and etc.)
   * from Dwg_Object instance.
   * @group Object Conversion Methods
   * @param obj_ptr Pointer to Dwg_Object instance.
   * @returns Returns one pointer to Dwg_Object_Object_TIO_Ptr instance.
   */
  dwg_object_to_object_tio(obj_ptr: Dwg_Object_Ptr): Dwg_Object_Object_TIO_Ptr {
    return this.wasmInstance.dwg_object_to_object_tio(obj_ptr)
  }

  /**
   * Converts Dwg_Object instance to Dwg_Object_Entity instance.
   * @group Object Conversion Methods
   * @param obj_ptr Pointer to Dwg_Object instance.
   * @returns Returns one pointer to Dwg_Object_Entity instance.
   */
  dwg_object_to_entity(obj_ptr: Dwg_Object_Ptr): Dwg_Object_Entity_Ptr {
    return this.wasmInstance.dwg_object_to_entity(obj_ptr)
  }

  /**
   * Gets Dwg_Entity_* instance (such as Dwg_Entity_LINE, Dwg_Entity_SPLINE, and etc.)
   * from Dwg_Object instance.
   * @group Object Conversion Methods
   * @param obj_ptr Pointer to Dwg_Object instance.
   * @returns Returns one pointer to Dwg_Object_Object_TIO_Ptr instance.
   */
  dwg_object_to_entity_tio(obj_ptr: Dwg_Object_Ptr): Dwg_Object_Object_TIO_Ptr {
    return this.wasmInstance.dwg_object_to_entity_tio(obj_ptr)
  }

  /**
   * Returns all of entities in the model space. Each item in returned array
   * is one Dwg_Object pointer (Dwg_Object*).
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of entities in the model space.
   */
  dwg_getall_entities_in_model_space(data: Dwg_Data_Ptr) {
    const wasmInstance = this.wasmInstance
    const model_space = wasmInstance.dwg_model_space_object(data)
    const entities = []
    let next = wasmInstance.get_first_owned_entity(model_space)
    while (next) {
      entities.push(next)
      next = wasmInstance.get_next_owned_entity(model_space, next)
    }
    return entities
  }

  /**
   * Returns all of objects in Dwg_Data instance with the specified type.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @param type Object type.
   * @returns Returns all of objects with the specified type.
   */
  dwg_getall_object_by_type(
    data: Dwg_Data_Ptr,
    type: Dwg_Object_Type
  ): Dwg_Object_Object_TIO_Ptr[] {
    const wasmInstance = this.wasmInstance
    const num_objects = wasmInstance.dwg_get_num_objects(data)
    const results = []
    for (let i = 0; i < num_objects; i++) {
      const obj = wasmInstance.dwg_get_object(data, i)
      const tio = wasmInstance.dwg_object_to_object_tio(obj)
      if (tio && wasmInstance.dwg_object_get_fixedtype(obj) == type) {
        results.push(tio)
      }
    }
    return results
  }

  /**
   * Returns all of objects in Dwg_Data instance with the specified type.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @param type Object type.
   * @returns Returns all of objects with the specified type.
   */
  dwg_getall_entity_by_type(
    data: Dwg_Data_Ptr,
    type: Dwg_Object_Type
  ): Dwg_Object_Entity_TIO_Ptr[] {
    const wasmInstance = this.wasmInstance
    const num_objects = wasmInstance.dwg_get_num_objects(data)
    const results = []
    for (let i = 0; i < num_objects; i++) {
      const obj = wasmInstance.dwg_get_object(data, i)
      const tio = wasmInstance.dwg_object_to_entity_tio(obj)
      if (tio && wasmInstance.dwg_object_get_fixedtype(obj) == type) {
        results.push(tio)
      }
    }
    return results
  }

  /**
   * Returns all of layer objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of layer objects in Dwg_Data instance.
   */
  dwg_getall_LAYER(data: Dwg_Data_Ptr): Dwg_Object_LAYER_Ptr[] {
    return this.dwg_getall_object_by_type(data, Dwg_Object_Type.DWG_TYPE_LAYER)
  }

  /**
   * Returns all of line type objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of line type objects in Dwg_Data instance.
   */
  dwg_getall_LTYPE(data: Dwg_Data_Ptr): Dwg_Object_LTYPE_Ptr[] {
    return this.dwg_getall_object_by_type(data, Dwg_Object_Type.DWG_TYPE_LTYPE)
  }

  /**
   * Returns all of text style objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of text style objects in Dwg_Data instance.
   */
  dwg_getall_STYLE(data: Dwg_Data_Ptr): Dwg_Object_STYLE_Ptr[] {
    return this.dwg_getall_object_by_type(data, Dwg_Object_Type.DWG_TYPE_STYLE)
  }

  /**
   * Returns all of dimension style objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of dimension style objects in Dwg_Data instance.
   */
  dwg_getall_DIMSTYLE(data: Dwg_Data_Ptr): Dwg_Object_DIMSTYLE_Ptr[] {
    return this.dwg_getall_object_by_type(
      data,
      Dwg_Object_Type.DWG_TYPE_DIMSTYLE
    )
  }

  /**
   * Returns all of viewport objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of viewport objects in Dwg_Data instance.
   */
  dwg_getall_VPORT(data: Dwg_Data_Ptr): Dwg_Object_VPORT_Ptr[] {
    return this.dwg_getall_object_by_type(data, Dwg_Object_Type.DWG_TYPE_VPORT)
  }

  /**
   * Returns all of layout objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of layout objects in Dwg_Data instance.
   */
  dwg_getall_LAYOUT(data: Dwg_Data_Ptr): number[] {
    return this.dwg_getall_object_by_type(data, Dwg_Object_Type.DWG_TYPE_LAYOUT)
  }

  /**
   * Returns all of block objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of block objects in Dwg_Data instance.
   */
  dwg_getall_BLOCK(data: Dwg_Data_Ptr): Dwg_Object_BLOCK_Ptr[] {
    return this.dwg_getall_object_by_type(data, Dwg_Object_Type.DWG_TYPE_BLOCK)
  }

  /**
   * Returns all of block header objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of block header objects in Dwg_Data instance.
   */
  dwg_getall_BLOCK_HEADER(data: Dwg_Data_Ptr): Dwg_Object_BLOCK_HEADER_Ptr[] {
    return this.dwg_getall_object_by_type(
      data,
      Dwg_Object_Type.DWG_TYPE_BLOCK_HEADER
    )
  }

  /**
   * Returns all of image definition objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of image definition objects in Dwg_Data instance.
   */
  dwg_getall_IMAGEDEF(data: Dwg_Data_Ptr): Dwg_Object_IMAGEDEF_Ptr[] {
    return this.dwg_getall_object_by_type(
      data,
      Dwg_Object_Type.DWG_TYPE_IMAGEDEF
    )
  }

  /**
   * Returns all of 2d vertex objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of 2d vertex objects in Dwg_Data instance.
   */
  dwg_getall_VERTEX_2D(data: Dwg_Data_Ptr): Dwg_Object_VERTEX_2D_Ptr[] {
    return this.dwg_getall_entity_by_type(
      data,
      Dwg_Object_Type.DWG_TYPE_VERTEX_2D
    )
  }

  /**
   * Returns all of 3d vertex objects in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of 3d vertex objects in Dwg_Data instance.
   */
  dwg_getall_VERTEX_3D(data: Dwg_Data_Ptr): Dwg_Object_VERTEX_3D_Ptr[] {
    return this.dwg_getall_entity_by_type(
      data,
      Dwg_Object_Type.DWG_TYPE_VERTEX_3D
    )
  }

  /**
   * Returns all of 2d polyline entities in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of 2d polyline entities in Dwg_Data instance.
   */
  dwg_getall_POLYLINE_2D(data: Dwg_Data_Ptr): Dwg_Entity_POLYLINE_2D_Ptr[] {
    return this.dwg_getall_entity_by_type(
      data,
      Dwg_Object_Type.DWG_TYPE_POLYLINE_2D
    )
  }

  /**
   * Returns all of 3d polyline entities in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of 3d polyline entities in Dwg_Data instance.
   */
  dwg_getall_POLYLINE_3D(data: Dwg_Data_Ptr): Dwg_Entity_POLYLINE_3D_Ptr[] {
    return this.dwg_getall_entity_by_type(
      data,
      Dwg_Object_Type.DWG_TYPE_POLYLINE_3D
    )
  }

  /**
   * Returns all of image entities in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of image entities in Dwg_Data instance.
   */
  dwg_getall_IMAGE(data: Dwg_Data_Ptr): Dwg_Entity_IMAGE_Ptr[] {
    return this.dwg_getall_entity_by_type(data, Dwg_Object_Type.DWG_TYPE_IMAGE)
  }

  /**
   * Returns all of point cloud entities in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of point cloud entities in Dwg_Data instance.
   */
  dwg_getall_POINTCLOUD(data: Dwg_Data_Ptr): Dwg_Entity_POINTCLOUD_Ptr[] {
    return this.dwg_getall_entity_by_type(
      data,
      Dwg_Object_Type.DWG_TYPE_POINTCLOUD
    )
  }

  /**
   * Returns all of lwpolyline entities in Dwg_Data instance.
   * @group GetAll Methods
   * @param data Pointer to Dwg_Data instance.
   * @returns Returns all of lwpolyline entities in Dwg_Data instance.
   */
  dwg_getall_LWPOLYLINE(data: Dwg_Data_Ptr): Dwg_Entity_LWPOLYLINE_Ptr[] {
    return this.dwg_getall_entity_by_type(
      data,
      Dwg_Object_Type.DWG_TYPE_LWPOLYLINE
    )
  }

  /**
   * Converts one C++ handle array to one JavaScript Dwg_Object_Ref array.
   * @group Array Methods
   * @param ptr Pointer to C++ handle array.
   * @param size The size of C++ handle array.
   * @returns Returns one JavaScript Dwg_Object_Ref array from the specified C++ handle array.
   */
  dwg_ptr_to_object_ref_array(
    ptr: Dwg_Array_Ptr,
    size: number
  ): Dwg_Object_Ref[] {
    return this.wasmInstance.dwg_ptr_to_object_ref_array(ptr, size)
  }

  /**
   * Converts one C++ handle array to one JavaScript Dwg_Object_Ref_Ptr array.
   * @group Array Methods
   * @param ptr Pointer to C++ handle array.
   * @param size The size of C++ handle array.
   * @returns Returns one JavaScript Dwg_Object_Ref_Ptr array from the specified C++ handle array.
   */
  dwg_ptr_to_object_ref_ptr_array(
    ptr: Dwg_Array_Ptr,
    size: number
  ): Dwg_Object_Ref_Ptr[] {
    return this.wasmInstance.dwg_ptr_to_object_ref_ptr_array(ptr, size)
  }

  /**
   * Converts one C++ wchar_t* array to one JavaScript string array.
   * @group Array Methods
   * @param ptr Pointer to C++ wchar_t* array.
   * @param size The size of C++ wchar_t* array.
   * @returns Returns one JavaScript string array from the specified C++ wchar_t* array.
   */
  dwg_ptr_to_wchar_string_array(ptr: Dwg_Array_Ptr, size: number): string[] {
    // const array = this.wasmInstance.dwg_ptr_to_char_string_array(ptr, size) as Array<Dwg_String>
    // return array.map(item => item.data)
    return this.wasmInstance.dwg_ptr_to_wchar_string_array(ptr, size)
  }

  /**
   * Converts one C++ unsigned char array to a JavaScript number array
   * (embind wrapper). Prefer {@link dwg_copy_bytes_from_heap} for binary
   * payloads that need an owned `Uint8Array`.
   * @group Array Methods
   * @param ptr Pointer to C++ unsigned char array.
   * @param size The size of C++ unsigned char array.
   * @returns Byte values as a number array, or null when empty.
   */
  dwg_ptr_to_unsigned_char_array(
    ptr: Dwg_Array_Ptr,
    size: number
  ): number[] | null {
    return this.wasmInstance.dwg_ptr_to_unsigned_char_array(ptr, size)
  }

  /**
   * Converts one C++ signed char array to one JavaScript number array.
   * @group Array Methods
   * @param ptr Pointer to C++ signed char array.
   * @param size The size of C++ signed char array.
   * @returns Returns one JavaScript number array from the specified C++ signed char array.
   */
  dwg_ptr_to_signed_char_array(ptr: Dwg_Array_Ptr, size: number): number[] {
    return this.wasmInstance.dwg_ptr_to_signed_char_array(ptr, size)
  }

  /**
   * Converts one C++ unsigned int16 array to one JavaScript number array.
   * @group Array Methods
   * @param ptr Pointer to C++ unsigned int16 array.
   * @param size The size of C++ unsigned int16 array.
   * @returns Returns one JavaScript number array from the specified C++ unsigned int16 array.
   */
  dwg_ptr_to_uint16_t_array(ptr: Dwg_Array_Ptr, size: number): number[] {
    return this.wasmInstance.dwg_ptr_to_uint16_t_array(ptr, size)
  }

  /**
   * Converts one C++ int16 array to one JavaScript number array.
   * @group Array Methods
   * @param ptr Pointer to C++ int16 array.
   * @param size The size of C++ int16 array.
   * @returns Returns one JavaScript number array from the specified C++ int16 array.
   */
  dwg_ptr_to_int16_t_array(ptr: Dwg_Array_Ptr, size: number): number[] {
    return this.wasmInstance.dwg_ptr_to_int16_t_array(ptr, size)
  }

  /**
   * Converts one C++ unsigned int32 array to one JavaScript number array.
   * @group Array Methods
   * @param ptr Pointer to C++ unsigned int32 array.
   * @param size The size of C++ unsigned int32 array.
   * @returns Returns one JavaScript number array from the specified C++ unsigned int32 array.
   */
  dwg_ptr_to_uint32_t_array(ptr: Dwg_Array_Ptr, size: number): number[] {
    return this.wasmInstance.dwg_ptr_to_uint32_t_array(ptr, size)
  }

  /**
   * Converts one C++ int32 array to one JavaScript number array.
   * @group Array Methods
   * @param ptr Pointer to C++ int32 array.
   * @param size The size of C++ int32 array.
   * @returns Returns one JavaScript number array from the specified C++ int32 array.
   */
  dwg_ptr_to_int32_t_array(ptr: Dwg_Array_Ptr, size: number): number[] {
    return this.wasmInstance.dwg_ptr_to_int32_t_array(ptr, size)
  }

  /**
   * Converts one C++ unsigned int64 array to one JavaScript number array.
   * @group Array Methods
   * @param ptr Pointer to C++ unsigned int64 array.
   * @param size The size of C++ unsigned int64 array.
   * @returns Returns one JavaScript number array from the specified C++ unsigned int64 array.
   */
  dwg_ptr_to_uint64_t_array(ptr: Dwg_Array_Ptr, size: number): number[] {
    return this.wasmInstance.dwg_ptr_to_uint64_t_array(ptr, size)
  }

  /**
   * Converts one C++ int64 array to one JavaScript number array.
   * @group Array Methods
   * @param ptr Pointer to C++ int64 array.
   * @param size The size of C++ int64 array.
   * @returns Returns one JavaScript number array from the specified C++ int64 array.
   */
  dwg_ptr_to_int64_t_array(ptr: Dwg_Array_Ptr, size: number): number[] {
    return this.wasmInstance.dwg_ptr_to_int64_t_array(ptr, size)
  }

  /**
   * Converts one C++ double array to one JavaScript number array.
   * @group Array Methods
   * @param ptr Pointer to C++ double array.
   * @param size The size of C++ double array.
   * @returns Returns one JavaScript number array from the specified C++ double array.
   */
  dwg_ptr_to_double_array(ptr: Dwg_Array_Ptr, size: number): number[] {
    return this.wasmInstance.dwg_ptr_to_double_array(ptr, size)
  }

  /**
   * Converts one C++ 2d point array to one JavaScript 2d point array.
   * @group Array Methods
   * @param ptr Pointer to C++ 2d point array.
   * @param size The size of C++ 2 point array.
   * @returns Returns one JavaScript 2d point array from the specified C++ 2d point array.
   */
  dwg_ptr_to_point2d_array(ptr: Dwg_Array_Ptr, size: number): DwgPoint2D[] {
    return this.wasmInstance.dwg_ptr_to_point2d_array(ptr, size)
  }

  /**
   * Converts one C++ 3d point array to one JavaScript 3d point array.
   * @group Array Methods
   * @param ptr Pointer to C++ 3d point array.
   * @param size The size of C++ 3d point array.
   * @returns Returns one JavaScript 3d point array from the specified C++ 3d point array.
   */
  dwg_ptr_to_point3d_array(ptr: Dwg_Array_Ptr, size: number): DwgPoint3D[] {
    return this.wasmInstance.dwg_ptr_to_point3d_array(ptr, size)
  }

  /**
   * Converts one C++ 4d point array to one JavaScript 4d point array.
   * @group Array Methods
   * @param ptr Pointer to C++ 4d point array.
   * @param size The size of C++ 4d point array.
   * @returns Returns one JavaScript 4d point array from the specified C++ 4d point array.
   */
  dwg_ptr_to_point4d_array(ptr: Dwg_Array_Ptr, size: number): DwgPoint4D[] {
    return this.wasmInstance.dwg_ptr_to_point4d_array(ptr, size)
  }

  /**
   * Converts one C++ line type array to one JavaScript line type array.
   * @group Array Methods
   * @param ptr Pointer to C++ line type array.
   * @param size The size of C++ line type array.
   * @returns Returns one JavaScript line type array from the specified C++ line type array.
   */
  dwg_ptr_to_ltype_dash_array(
    ptr: Dwg_Array_Ptr,
    size: number
  ): Dwg_LTYPE_Dash[] {
    return this.wasmInstance.dwg_ptr_to_ltype_dash_array(ptr, size)
  }

  /**
   * Converts one C++ table cell array to one JavaScript table cell array.
   * @group Array Methods
   * @group Dwg_Entity_TABLE Methods
   * @param ptr Pointer to C++ table cell array.
   * @param size The size of C++ table cell array.
   * @returns Returns one JavaScript table cell array from the specified C++ table cell array.
   */
  dwg_ptr_to_table_cell_array(
    ptr: Dwg_Array_Ptr,
    size: number
  ): Dwg_TABLE_Cell[] {
    return this.wasmInstance.dwg_ptr_to_table_cell_array(ptr, size)
  }

  /**
   * Converts one C++ hatch definition line array to one JavaScript hatch definition line array.
   * @group Array Methods
   * @group Dwg_Entity_HATCH Methods
   * @param ptr Pointer to C++ hatch definition line array.
   * @param size The size of C++ hatch definition line array.
   * @returns Returns one JavaScript hatch definition line array from the specified C++ hatch definition line array.
   */
  dwg_ptr_to_hatch_defline_array(
    ptr: Dwg_Array_Ptr,
    size: number
  ): Dwg_HATCH_DefLine[] {
    return this.wasmInstance.dwg_ptr_to_hatch_defline_array(ptr, size)
  }

  /**
   * Converts one C++ hatch path array to one JavaScript hatch path array.
   * @group Array Methods
   * @group Dwg_Entity_HATCH Methods
   * @param ptr Pointer to C++ hatch path array.
   * @param size The size of C++ hatch path array.
   * @returns Returns one JavaScript hatch path array from the specified C++ hatch path array.
   */
  dwg_ptr_to_hatch_path_array(
    ptr: Dwg_Array_Ptr,
    size: number
  ): Dwg_HATCH_Path[] {
    return this.wasmInstance.dwg_ptr_to_hatch_path_array(ptr, size)
  }

  /**
   * Converts one C++ hatch gradient color array to one JavaScript hatch gradient color array.
   * @group Array Methods
   * @group Dwg_Entity_HATCH Methods
   * @param ptr Pointer to C++ hatch gradient color array.
   * @param size The size of C++ hatch gradient color array.
   * @returns Returns one JavaScript hatch gradient color array from the specified C++ hatch gradient color array.
   */
  dwg_ptr_to_hatch_gradient_color_array(
    ptr: Dwg_Array_Ptr,
    size: number
  ): DwgGradientColor[] {
    return this.wasmInstance.dwg_ptr_to_hatch_gradient_color_array(ptr, size)
  }

  /**
   * Converts one C++ mline vertex array to one JavaScript mline vertex array.
   * @group Array Methods
   * @group Dwg_Entity_MLINE Methods
   * @param ptr Pointer to C++ mline vertex array.
   * @param size The size of C++ mline vertex array.
   * @returns Returns one JavaScript mline vertex array from the specified C++ mline vertex array.
   */
  dwg_ptr_to_mline_vertex_array(
    ptr: Dwg_Array_Ptr,
    size: number
  ): Dwg_MLINE_Vertex[] {
    return this.wasmInstance.dwg_ptr_to_mline_vertex_array(ptr, size)
  }

  /**
   * Generic field value getter. Used to get the field value of one object or entity.
   * @group Dynamic API Methods
   * @param obj Pointer to one object or entity
   * @param field Field name of one object or entity
   * @returns Returns the field value of one object or entity.
   */
  dwg_dynapi_entity_value(
    obj: Dwg_Object_Object_TIO_Ptr | Dwg_Object_Entity_TIO_Ptr,
    field: string
  ): Dwg_Field_Value {
    const value = this.wasmInstance.dwg_dynapi_entity_value(
      obj,
      field
    ) as Dwg_Field_Value
    if (value.bin && this.decoder) {
      value.data = this.decoder.decode(value.bin)
    }
    if (typeof value.data === 'string') {
      value.data = decodeUnicodeEscapes(value.data)
    }
    return value
  }

  /**
   * Returns the decoded field data of one object or entity.
   * @group Dynamic API Methods
   */
  dwg_dynapi_entity_data<T>(
    obj: Dwg_Object_Object_TIO_Ptr | Dwg_Object_Entity_TIO_Ptr,
    field: string
  ): T {
    return this.dwg_dynapi_entity_value(obj, field).data as T
  }

  /** Soft upper bound for ACIS SAB copies from untrusted DWGs. */
  static readonly MAX_SAB_BYTES = 64 * 1024 * 1024

  /**
   * Copies binary data from the WASM heap into an owned `Uint8Array` using
   * the existing embind `dwg_ptr_to_unsigned_char_array` binding (no HEAPU8
   * export / WASM rebuild required).
   *
   * @param pointer - Byte offset within the heap.
   * @param length - Number of bytes to copy.
   * @returns A copy that remains valid after the drawing is freed.
   */
  dwg_copy_bytes_from_heap(pointer: number, length: number): Uint8Array {
    if (
      !Number.isSafeInteger(pointer) ||
      pointer <= 0 ||
      !Number.isSafeInteger(length) ||
      length <= 0
    ) {
      throw new RangeError('Invalid WASM heap byte range')
    }
    if (length > LibreDwg.MAX_SAB_BYTES) {
      throw new RangeError('WASM heap byte range exceeds maximum size')
    }

    // The exported embind symbol is *_wrapper: uintptr_t + size -> number[].
    const copied = this.dwg_ptr_to_unsigned_char_array(pointer, length)
    if (!Array.isArray(copied) || copied.length !== length) {
      throw new RangeError('WASM heap byte range is out of bounds')
    }
    return Uint8Array.from(copied)
  }

  /**
   * Header field value getter. Used to get the field value of dwg/dxf header.
   * @group Dynamic API Methods
   * @param data Pointer to Dwg_Data instance.
   * @param field Field name of header.
   * @returns Returns the field value of dwg/dxf header.
   */
  dwg_dynapi_header_value(data: Dwg_Data_Ptr, field: string): Dwg_Field_Value {
    return this.wasmInstance.dwg_dynapi_header_value(data, field)
  }

  /**
   * Returns the field data of dwg/dxf header.
   * @group Dynamic API Methods
   */
  dwg_dynapi_header_data<T>(data: Dwg_Data_Ptr, field: string): T {
    return this.dwg_dynapi_header_value(data, field).data as T
  }

  /**
   * The common field value getter. Used to get the value of object or entity common fields.
   * @group Dynamic API Methods
   * @param obj Pointer to one object or entity
   * @param field The name of object or entity common fields.
   * @returns Returns the value of object or entity common fields.
   */
  dwg_dynapi_common_value(
    obj: Dwg_Object_Object_TIO_Ptr | Dwg_Object_Entity_TIO_Ptr,
    field: string
  ): Dwg_Field_Value {
    return this.wasmInstance.dwg_dynapi_common_value(obj, field)
  }

  /**
   * Returns the field data of object or entity common fields.
   * @group Dynamic API Methods
   */
  dwg_dynapi_common_data<T>(
    obj: Dwg_Object_Object_TIO_Ptr | Dwg_Object_Entity_TIO_Ptr,
    field: string
  ): T {
    return this.dwg_dynapi_common_value(obj, field).data as T
  }

  /**
   * The field of one object or entity may not be primitive type. It means one field may consist of
   * multiple sub-fields. This method is used to get the sub-field value of those complex field.
   * @group Dynamic API Methods
   * @param obj Pointer to one object or entity.
   * @param subclass The class name of the field with complex type.
   * @param field The field name of one object or entit.
   * @returns Returns the sub-field value of one complex field.
   */
  dwg_dynapi_subclass_value(
    obj: Dwg_Object_Object_TIO_Ptr | Dwg_Object_Entity_TIO_Ptr,
    subclass: string,
    field: string
  ): Dwg_Field_Value {
    const value = this.wasmInstance.dwg_dynapi_subclass_value(
      obj,
      subclass,
      field,
      this.activeDwg
    ) as Dwg_Field_Value
    if (value.bin && this.decoder) {
      value.data = this.decoder.decode(value.bin)
    }
    if (typeof value.data === 'string') {
      value.data = decodeUnicodeEscapes(value.data)
    }
    return value
  }

  /**
   * Returns the sub-field data of one complex field.
   * @group Dynamic API Methods
   */
  dwg_dynapi_subclass_data<T>(
    obj: Dwg_Object_Object_TIO_Ptr | Dwg_Object_Entity_TIO_Ptr,
    subclass: string,
    field: string
  ): T {
    return this.dwg_dynapi_subclass_value(obj, subclass, field).data as T
  }

  /**
   * Returns the struct size of a dynapi subclass.
   */
  dwg_dynapi_subclass_size(subclass: string): number {
    return this.wasmInstance.dwg_dynapi_subclass_size(subclass)
  }

  /**
   * Returns the byte offset of a field within an entity struct.
   */
  dwg_dynapi_entity_field_offset(
    entity: Dwg_Object_Entity_TIO_Ptr,
    field: string
  ): number {
    return this.wasmInstance.dwg_dynapi_entity_field_offset(entity, field)
  }

  /**
   * Returns the byte offset of a field within a dynapi subclass struct.
   */
  dwg_dynapi_subclass_field_offset(subclass: string, field: string): number {
    return this.wasmInstance.dwg_dynapi_subclass_field_offset(subclass, field)
  }

  /**
   * Returns the handle of one Dwg_Object instance.
   * @group Dwg_Object Methods
   * @param ptr Pointer to one Dwg_Object instance.
   * @returns Returns the handle of one Dwg_Object instance.
   */
  dwg_object_get_handle_object(ptr: Dwg_Object_Ptr): Dwg_Handle {
    return this.wasmInstance.dwg_object_get_handle_object(ptr)
  }

  /**
   * Returns the handle of one Dwg_Object_Object instance.
   * @group Dwg_Object_Object Methods
   * @param ptr Pointer to one Dwg_Object_Object instance.
   * @returns Returns the handle of one Dwg_Object_Object instance.
   */
  dwg_object_object_get_handle_object(ptr: Dwg_Object_Object_Ptr): Dwg_Handle {
    return this.wasmInstance.dwg_object_object_get_handle_object(ptr)
  }

  /**
   * Returns the owner handle of one Dwg_Object_Object instance.
   * @group Dwg_Object_Object Methods
   * @param ptr Pointer to one Dwg_Object_Object instance.
   * @returns Returns the owner handle of one Dwg_Object_Object instance.
   */
  dwg_object_object_get_ownerhandle_object(
    ptr: Dwg_Object_Object_Ptr
  ): Dwg_Object_Ref {
    return this.wasmInstance.dwg_object_object_get_ownerhandle_object(ptr)
  }

  /**
   * Returns the handle of one Dwg_Object_Entity instance.
   * @group Dwg_Object_Entity Methods
   * @param ptr Pointer to one Dwg_Object_Entity instance.
   * @returns Returns the handle of one Dwg_Object_Entity instance.
   */
  dwg_object_entity_get_handle_object(ptr: Dwg_Object_Entity_Ptr): Dwg_Handle {
    return this.wasmInstance.dwg_object_entity_get_handle_object(ptr)
  }

  /**
   * Returns the owner handle of one Dwg_Object_Entity instance.
   * @group Dwg_Object_Entity Methods
   * @param ptr Pointer to one Dwg_Object_Entity instance.
   * @returns Returns the owner handle of one Dwg_Object_Entity instance.
   */
  dwg_object_entity_get_ownerhandle_object(
    ptr: Dwg_Object_Entity_Ptr
  ): Dwg_Object_Ref {
    return this.wasmInstance.dwg_object_entity_get_ownerhandle_object(ptr)
  }

  /**
   * Returns hard-owner ID/handle to owner dictionary of one Dwg_Object_Entity instance.
   * @group Dwg_Object_Entity Methods
   * @param ptr Pointer to one Dwg_Object_Entity instance.
   * @returns Returns hard-owner ID/handle to owner dictionary of one Dwg_Object_Entity instance.
   */
  dwg_object_entity_get_xdicobjhandle_object(
    ptr: Dwg_Object_Entity_Ptr
  ): Dwg_Object_Ref {
    return this.wasmInstance.dwg_object_entity_get_xdicobjhandle_object(ptr)
  }

  /**
   * Returns the layer handle of one Dwg_Object_Entity instance.
   * @group Dwg_Object_Entity Methods
   * @param ptr Pointer to one Dwg_Object_Entity instance.
   * @returns Returns the layer handle of one Dwg_Object_Entity instance.
   */
  dwg_object_entity_get_layer_object_ref(
    ptr: Dwg_Object_Entity_Ptr
  ): Dwg_Object_Ref {
    return this.wasmInstance.dwg_object_entity_get_layer_object_ref(ptr)
  }

  /**
   * Returns the line type handle of one Dwg_Object_Entity instance.
   * @group Dwg_Object_Entity Methods
   * @param ptr Pointer to one Dwg_Object_Entity instance.
   * @returns Returns the line type handle of one Dwg_Object_Entity instance.
   */
  dwg_object_entity_get_ltype_object_ref(
    ptr: Dwg_Object_Entity_Ptr
  ): Dwg_Object_Ref {
    return this.wasmInstance.dwg_object_entity_get_ltype_object_ref(ptr)
  }

  /**
   * Returns color value of one Dwg_Object_Entity instance.
   * @group Dwg_Object_Entity Methods
   * @param ptr Pointer to one Dwg_Object_Entity instance.
   * @returns Returns color value of one Dwg_Object_Entity instance.
   */
  dwg_object_entity_get_color_object(ptr: Dwg_Object_Entity_Ptr): Dwg_Color {
    return this.wasmInstance.dwg_object_entity_get_color_object(ptr)
  }

  /**
   * Returns xdata of one Dwg_Object_Entity instance.
   * @group Dwg_Object_Entity Methods
   * @param ptr Pointer to one Dwg_Object_Entity instance.
   * @returns Returns xdata of one Dwg_Object_Entity instance.
   */
  dwg_object_entity_get_xdata(ptr: Dwg_Object_Entity_Ptr): DwgXData {
    return this.wasmInstance.dwg_object_entity_get_xdata(ptr)
  }

  /**
   * Returns the extension dictionary handle of a Dwg_Object_Object instance.
   * @group Dwg_Object_Object Methods
   * @param ptr Pointer to one Dwg_Object_Object instance.
   * @returns Object ref for the extension dictionary, or null when absent.
   */
  dwg_object_object_get_xdicobjhandle_object(
    ptr: Dwg_Object_Object_Ptr
  ): Dwg_Object_Ref | null {
    return this.wasmInstance.dwg_object_object_get_xdicobjhandle_object(ptr)
  }

  /**
   * Returns XRECORD payload as DXF group-code / value pairs.
   * @group Dwg_Object_XRECORD Methods
   * @param ptr Pointer to one Dwg_Object_XRECORD instance (object tio).
   * @returns Array of `{ code, value }` groups.
   */
  dwg_object_xrecord_get_xdata(
    ptr: Dwg_Object_Object_TIO_Ptr
  ): { code: number; value: unknown }[] {
    return this.wasmInstance.dwg_object_xrecord_get_xdata(ptr) ?? []
  }

  /**
   * Returns pointer to BLOCK_HEADER owner for generic entity from ent->ownerhandle.
   * @group Dwg_Object_Entity Methods
   * @param ptr Pointer to one Dwg_Object_Entity instance.
   * @returns Returns pointer to BLOCK_HEADER owner.
   */
  dwg_entity_owner(ptr: Dwg_Object_Entity_TIO_Ptr): Dwg_Object_Entity_TIO_Ptr {
    const wasmInstance = this.wasmInstance
    return wasmInstance.dwg_entity_owner(ptr)
  }

  /**
   * Returns block name of one Dwg_Entity_* instance with one block field. For example,
   * dimension entities have one 'block' field which represents the block that contains
   * the entities that make up the dimension picture.
   * @group Dwg_Entity_* Methods
   * @param ptr Pointer to one Dwg_Entity_* instance  with one block field.
   * @param field Field name of the block.
   * @returns Returns block name of one Dwg_Entity_* instance.
   */
  dwg_entity_get_block_name(
    ptr: Dwg_Object_Entity_TIO_Ptr,
    field: string
  ): string {
    const wasmInstance = this.wasmInstance
    const block_header_ref = this.dwg_dynapi_entity_data<number>(ptr, field)
    const block_header_obj = wasmInstance.dwg_ref_get_object(block_header_ref)
    const block_header_tio =
      wasmInstance.dwg_object_to_object_tio(block_header_obj)
    const block = this.dwg_entity_block_header_get_block(block_header_tio)
    return block.name
  }

  /**
   * Returns dimension style name of one Dwg_Entity_* instance with one dimension style
   * field.
   * @group Dwg_Entity_* Methods
   * @param ptr Pointer to one Dwg_Entity_* instance.
   * @param field Field name of the dimension style.
   * @returns Returns dimension style name of one Dwg_Entity_* instance.
   */
  dwg_entity_get_dimstyle_name(
    ptr: Dwg_Object_Entity_TIO_Ptr,
    field: string = 'dimstyle'
  ): string {
    const wasmInstance = this.wasmInstance
    const dimstyle_ref = this.dwg_dynapi_entity_data<number>(ptr, field)
    const dimstyle_obj = wasmInstance.dwg_ref_get_object(dimstyle_ref)
    const dimstyle_tio = wasmInstance.dwg_object_to_object_tio(dimstyle_obj)
    const dimstyle_name = this.dwg_dynapi_entity_data<string>(dimstyle_tio, 'name')
    return dimstyle_name
  }

  /**
   * Returns block entity pointed by the specified block header.
   * @group Dwg_Entity_BLOCK_HEADER Methods
   * @param ptr Pointer to one Dwg_Entity_BLOCK_HEADER instance.
   * @returns Returns block entity pointed by the specified block header.
   */
  dwg_entity_block_header_get_block(
    ptr: Dwg_Object_BLOCK_HEADER_Ptr
  ): Dwg_Entity_BLOCK {
    const wasmInstance = this.wasmInstance
    const block_ref = this.dwg_dynapi_entity_data<number>(ptr, 'block_entity')
    const block_obj = wasmInstance.dwg_ref_get_object(block_ref)
    const block_tio = wasmInstance.dwg_object_to_entity_tio(block_obj)
    const name = this.dwg_dynapi_entity_data<string>(block_tio, 'name')
    const base_pt = this.dwg_dynapi_entity_data<DwgPoint2D>(block_tio, 'base_pt')
    return {
      name,
      base_pt // preR13 only
    }
  }

  /**
   * Returns preview image of the block pointed by the specified block header.
   * @group Dwg_Entity_BLOCK_HEADER Methods
   * @param ptr Pointer to one Dwg_Entity_BLOCK_HEADER instance.
   * @returns Returns preview image of the block pointed by the specified block header.
   */
  dwg_entity_block_header_get_preview(
    ptr: Dwg_Object_BLOCK_HEADER_Ptr
  ): Uint8Array | null {
    const wasm = this.wasmInstance
    if (typeof wasm.dwg_entity_block_header_get_preview !== 'function') {
      return null
    }
    const result = wasm.dwg_entity_block_header_get_preview(ptr) as {
      data?: Uint8Array | null
    }
    return (result?.data as Uint8Array | null) ?? null
  }

  /**
   * Returns preview binary data of one entity (common entity preview field).
   * For PROXY_ENTITY this contains the proxy graphics data.
   */
  dwg_entity_get_preview(ptr: Dwg_Object_Ptr): Uint8Array | null {
    const wasm = this.wasmInstance
    if (typeof wasm.dwg_entity_get_preview !== 'function') {
      return null
    }
    const result = wasm.dwg_entity_get_preview(ptr) as {
      data?: Uint8Array | null
    }
    return (result?.data as Uint8Array | null) ?? null
  }

  /**
   * Returns entity binary data of one Dwg_Entity_PROXY_ENTITY instance.
   * @group Dwg_Entity_PROXY_ENTITY Methods
   * @param ptr Pointer to one Dwg_Entity_PROXY_ENTITY instance.
   * @returns Entity data bytes, or null when absent.
   */
  dwg_entity_proxy_entity_get_entity_data(
    ptr: Dwg_Entity_PROXY_ENTITY_Ptr
  ): Uint8Array | null {
    const wasm = this.wasmInstance
    if (typeof wasm.dwg_entity_proxy_entity_get_entity_data !== 'function') {
      return null
    }
    const result = wasm.dwg_entity_proxy_entity_get_entity_data(ptr) as {
      data?: Uint8Array | null
    }
    return (result?.data as Uint8Array | null) ?? null
  }

  /**
   * Returns binary OLE payload of one Dwg_Entity_OLE2FRAME instance.
   * Uses data_size so embedded NUL bytes are preserved (unlike dynapi TF).
   * @group Dwg_Entity_OLE2FRAME Methods
   */
  dwg_entity_ole2frame_get_data(
    ptr: Dwg_Entity_OLE2FRAME_Ptr
  ): Uint8Array | null {
    const wasm = this.wasmInstance
    if (typeof wasm.dwg_entity_ole2frame_get_data !== 'function') {
      return null
    }
    const result = wasm.dwg_entity_ole2frame_get_data(ptr) as {
      data?: Uint8Array | null
    }
    return (result?.data as Uint8Array | null) ?? null
  }

  /**
   * Returns binary OLE payload of one Dwg_Entity_OLEFRAME instance.
   * Uses data_size so embedded NUL bytes are preserved (unlike dynapi TF).
   * @group Dwg_Entity_OLEFRAME Methods
   */
  dwg_entity_oleframe_get_data(
    ptr: Dwg_Entity_OLEFRAME_Ptr
  ): Uint8Array | null {
    const wasm = this.wasmInstance
    if (typeof wasm.dwg_entity_oleframe_get_data !== 'function') {
      return null
    }
    const result = wasm.dwg_entity_oleframe_get_data(ptr) as {
      data?: Uint8Array | null
    }
    return (result?.data as Uint8Array | null) ?? null
  }

  /**
   * Returns the first entity owned by the block header or null
   * @group Dwg_Entity_BLOCK_HEADER Methods
   * @param ptr Pointer to the block header.
   * @returns Returns the first entity owned by the block header or null
   */
  get_first_owned_entity(ptr: Dwg_Object_Ptr): Dwg_Object_Ptr {
    return this.wasmInstance.get_first_owned_entity(ptr)
  }

  /**
   * Returns the next entity owned by the block header or null.
   * @group Dwg_Entity_BLOCK_HEADER Methods
   * @param ptr Pointer to the block header.
   * @param current Pointer to the current entity in the block header.
   * @returns Returns the next entity owned by the block header or null.
   */
  get_next_owned_entity(
    ptr: Dwg_Object_Ptr,
    current: Dwg_Object_Ptr
  ): Dwg_Object_Ptr {
    return this.wasmInstance.get_next_owned_entity(ptr, current)
  }

  /**
   * Returns text style name of one Dwg_Entity_MTEXT instance.
   * @group Dwg_Entity_MTEXT Methods
   * @param ptr Pointer to one Dwg_Entity_MTEXT instance.
   * @returns Returns text style name of one Dwg_Entity_MTEXT instance.
   */
  dwg_entity_mtext_get_style_name(ptr: Dwg_Entity_MTEXT_Ptr): string {
    const wasmInstance = this.wasmInstance
    const style_ref = this.dwg_dynapi_entity_data<number>(ptr, 'style')
    const style_obj = wasmInstance.dwg_ref_get_object(style_ref)
    const style_tio = wasmInstance.dwg_object_to_object_tio(style_obj)
    const name = this.dwg_dynapi_entity_data<string>(style_tio, 'name')
    return name
  }

  /**
   * Returns text style name of one Dwg_Entity_TEXT instance.
   * @group Dwg_Entity_TEXT Methods
   * @param ptr Pointer to one Dwg_Entity_TEXT instance.
   * @returns Returns text style name of one Dwg_Entity_TEXT instance.
   */
  dwg_entity_text_get_style_name(ptr: Dwg_Entity_TEXT_Ptr): string {
    return this.dwg_entity_mtext_get_style_name(ptr)
  }

  /**
   * Returns the number of points in Dwg_Entity_POLYLINE_2D.
   * @group Dwg_Entity_POLYLINE_2D Methods
   * @param ptr Pointer to one Dwg_Object (not Dwg_Entity_POLYLINE_2D) instance.
   * @returns Returns the number of points in one Dwg_Entity_POLYLINE_2D.
   */
  dwg_entity_polyline_2d_get_numpoints(ptr: Dwg_Object_Ptr): number {
    const wasmInstance = this.wasmInstance
    return wasmInstance.dwg_entity_polyline_2d_get_numpoints(ptr).data as number
  }

  /**
   * Returns points in Dwg_Entity_POLYLINE_2D.
   * @group Dwg_Entity_POLYLINE_2D Methods
   * @param ptr Pointer to one Dwg_Object (not Dwg_Entity_POLYLINE_2D) instance.
   * @returns Returns points in one Dwg_Entity_POLYLINE_2D.
   */
  dwg_entity_polyline_2d_get_points(ptr: Dwg_Object_Ptr): DwgPoint2D[] {
    const wasmInstance = this.wasmInstance
    return wasmInstance.dwg_entity_polyline_2d_get_points(ptr)
      .data as DwgPoint2D[]
  }

  /**
   * Returns vertices in Dwg_Entity_POLYLINE_2D.
   * @group Dwg_Entity_POLYLINE_2D Methods
   * @param ptr Pointer to one Dwg_Object (not Dwg_Entity_POLYLINE_2D) instance.
   * @returns Returns vertices in one Dwg_Entity_POLYLINE_2D.
   */
  dwg_entity_polyline_2d_get_vertices(
    ptr: Dwg_Object_Ptr
  ): Dwg_Entity_VERTEX_2D[] {
    const wasmInstance = this.wasmInstance
    return wasmInstance.dwg_entity_polyline_2d_get_vertices(ptr)
      .data as Dwg_Entity_VERTEX_2D[]
  }

  /**
   * Returns an owned copy of a leftover AcDs SAB/ASM record matched by handle.
   * LibreDWG normally moves ACIS payloads onto decoded 3DSOLID-like entities;
   * this helper only sees records that were not consumed (thumbnails, unknown
   * owners, etc.).
   * @param ptr Pointer to the DWG object.
   * @returns Binary data, or null if no leftover payload is available.
   */
  dwg_object_get_acds_sab(ptr: Dwg_Object_Ptr): Uint8Array | null {
    const record = this.wasmInstance.dwg_object_get_acds_sab(ptr)
    return record ? this.dwg_copy_bytes_from_heap(record.pointer, record.size) : null
  }

  /**
   * Returns the control mesh of one subdivision mesh (Dwg_Entity_MESH).
   * @group Dwg_Entity_MESH Methods
   * @param ptr Pointer to one Dwg_Object (not Dwg_Entity_MESH) instance.
   * @returns `vertices` is a flat array of x, y, z. `faces` lists, for each
   * face, its vertex count followed by that many vertex indices. `success` is
   * false when the object is not a readable MESH, in which case the arrays are
   * empty. The face list is not checked against the vertex array.
   */
  dwg_entity_mesh_get_data(ptr: Dwg_Object_Ptr): {
    success: boolean
    subdivisionLevel: number
    vertices: Float64Array
    faces: Uint32Array
  } {
    const wasmInstance = this.wasmInstance
    // `subdivisionLevel` is DXF 91 (num_subdiv_vertex), not DXF 71 (dlevel,
    // the mesh version).
    const result = wasmInstance.dwg_entity_mesh_get_data(ptr)
    return {
      success: result.success === true,
      subdivisionLevel: result.subdivisionLevel ?? 0,
      vertices: result.vertices ?? new Float64Array(0),
      faces: result.faces ?? new Uint32Array(0)
    }
  }

  /**
   * Returns the vertices and faces of one polyface mesh (Dwg_Entity_POLYLINE_PFACE).
   * @group Dwg_Entity_POLYLINE_PFACE Methods
   * @param ptr Pointer to one Dwg_Object (not Dwg_Entity_POLYLINE_PFACE) instance.
   * @returns `success` is false when the object is not a readable polyface
   * mesh, in which case the arrays are empty. `points` is a flat array of
   * x, y, z. `faces` holds four signed 1-based vertex indices per face: 0 marks
   * an unused slot and a negative value marks a hidden edge. The indices are
   * not checked against the point array.
   */
  dwg_entity_polyline_pface_get_mesh(ptr: Dwg_Object_Ptr): {
    success: boolean
    points: Float64Array
    faces: Int32Array
  } {
    const wasmInstance = this.wasmInstance
    const result = wasmInstance.dwg_entity_polyline_pface_get_mesh(ptr)
    return {
      success: result.success === true,
      points: result.points ?? new Float64Array(0),
      faces: result.faces ?? new Int32Array(0)
    }
  }

  /**
   * Returns the number of points in Dwg_Entity_POLYLINE_3D.
   * @group Dwg_Entity_POLYLINE_3D Methods
   * @param ptr Pointer to one Dwg_Object (not Dwg_Entity_POLYLINE_3D) instance.
   * @returns Returns the number of points in one Dwg_Entity_POLYLINE_3D.
   */
  dwg_entity_polyline_3d_get_numpoints(ptr: Dwg_Object_Ptr): number {
    const wasmInstance = this.wasmInstance
    return wasmInstance.dwg_entity_polyline_3d_get_numpoints(ptr).data as number
  }

  /**
   * Returns points in Dwg_Entity_POLYLINE_3D.
   * @group Dwg_Entity_POLYLINE_3D Methods
   * @param ptr Pointer to one Dwg_Object (not Dwg_Entity_POLYLINE_3D) instance.
   * @returns Returns points in one Dwg_Entity_POLYLINE_3D.
   */
  dwg_entity_polyline_3d_get_points(ptr: Dwg_Object_Ptr): DwgPoint3D[] {
    const wasmInstance = this.wasmInstance
    return wasmInstance.dwg_entity_polyline_3d_get_points(ptr)
      .data as DwgPoint3D[]
  }

  /**
   * Returns vertices in Dwg_Entity_POLYLINE_3D.
   * @group Dwg_Entity_POLYLINE_3D Methods
   * @param ptr Pointer to one Dwg_Object (not Dwg_Entity_POLYLINE_3D) instance.
   * @returns Returns vertices in one Dwg_Entity_POLYLINE_3D.
   */
  dwg_entity_polyline_3d_get_vertices(
    ptr: Dwg_Object_Ptr
  ): Dwg_Entity_VERTEX_3D[] {
    const wasmInstance = this.wasmInstance
    return wasmInstance.dwg_entity_polyline_3d_get_vertices(ptr)
      .data as Dwg_Entity_VERTEX_3D[]
  }

  /**
   * Returns attributes associated with INSERT entity.
   * @group Dwg_Entity_INSERT Methods
   * @param ptr Pointer to one Dwg_Object (not Dwg_Entity_INSERT) instance.
   * @returns Returns attributes associated with INSERT entity.
   */
  dwg_entity_insert_get_attribs(
    ptr: Dwg_Object_Ptr
  ): number[] {
    const wasmInstance = this.wasmInstance
    return wasmInstance.dwg_entity_insert_get_attribs(ptr)
      .data as number[]
  }

  /**
   * Returns texts in Dwg_Object_DICTIONARY.
   * @group Dwg_Object_DICTIONARY Methods
   * @param ptr Pointer to one Dwg_Object (not Dwg_Object_DICTIONARY) instance.
   * @returns Returns texts in one Dwg_Object_DICTIONARY.
   */
  dwg_object_dictionary_get_texts(
    ptr: Dwg_Object_Ptr
  ): string[] {
    const wasmInstance = this.wasmInstance
    return wasmInstance.dwg_object_dictionary_get_texts(ptr)
      .data as string[]
  }

  static createByWasmInstance(wasmInstance: MainModule): LibreDwgEx {
    return this.instance == null
      ? (new LibreDwg(wasmInstance) as LibreDwgEx)
      : this.instance
  }

  static async create(filepath?: string): Promise<LibreDwgEx> {
    const wasmInstance =
      filepath == null
        ? await createModule()
        : await createModule({
            locateFile: (filename: string) => {
              return `${filepath}/${filename}`
            }
          })
    return this.createByWasmInstance(wasmInstance)
  }
}
