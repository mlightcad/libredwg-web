#include <cstdint>
#include <cstring>
#include <emscripten/bind.h>
#include <string>
#include <vector>

#include "dwg.h"
#include "dwg_api.h"
#ifdef __cplusplus
extern "C" {
#endif
#include "bits.h"
#ifdef __cplusplus
}
#endif
#include "binding_common.h"


using namespace emscripten;

emscripten::val dwg_object_get_acds_sab_wrapper(Dwg_Object_Ptr obj_ptr) {
  const Dwg_Object* obj = reinterpret_cast<const Dwg_Object*>(obj_ptr);
  if (!obj || !obj->parent) return emscripten::val::null();
  const Dwg_Data* dwg = obj->parent;
  for (BITCODE_BL i = dwg->acds.num_records; dwg->acds.records && i > 0; --i) {
    const Dwg_AcDs_Record* record = &dwg->acds.records[i - 1];
    if (record->handle != obj->handle.value || !record->data ||
        !((record->size >= 15 && std::memcmp(record->data, "ACIS BinaryFile", 15) == 0) ||
          (record->size >= 14 && std::memcmp(record->data, "ASM BinaryFile", 14) == 0)))
      continue;
    emscripten::val result = emscripten::val::object();
    result.set("pointer", reinterpret_cast<uintptr_t>(record->data));
    result.set("size", record->size);
    return result;
  }
  return emscripten::val::null();
}

uintptr_t dwg_entity_owner_wrapper(Dwg_Object_Entity_Ptr ent_ptr) {
  const void * ent = reinterpret_cast<const void *>(ent_ptr);
  return reinterpret_cast<uintptr_t>(dwg_entity_owner(ent));
}

emscripten::val dwg_entity_polyline_2d_get_numpoints_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  int error = 0;
  auto numpoints = dwg_object_polyline_2d_get_numpoints(obj, &error);

  emscripten::val result = emscripten::val::object();
  result.set("error", error);
  result.set("data", numpoints);
  return result;
}

emscripten::val dwg_entity_polyline_2d_get_points_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  int error = 0;
  auto numpoints = dwg_object_polyline_2d_get_numpoints(obj, &error);
  if (error != 0) {
    emscripten::val result = emscripten::val::object();
    result.set("success", false);
    result.set("message", std::string("Failed to get the number of points!"));
    result.set("data", numpoints);
    return result;
  }
  
  auto points = dwg_object_polyline_2d_get_points(obj, &error);
  if (error != 0) {
    emscripten::val result = emscripten::val::object();
    result.set("success", false);
    result.set("message", std::string("Failed to get points!"));
    emscripten::val points_obj = emscripten::val::array();
    for (int i = 0; i < numpoints; ++i) {
        points_obj.call<void>("push", point2d_to_js_object(&points[i]));
    }
    result.set("data", points_obj);
    return result;
  }

  emscripten::val result = emscripten::val::object();
  emscripten::val points_obj = emscripten::val::array();
  for (int index = 0; index < numpoints; ++index) {
    auto point = points[index];
    emscripten::val point_obj = point2d_to_js_object(&point);
    points_obj.call<void>("push", point_obj);
  }

  result.set("success", true);
  result.set("data", points_obj);
  free(points);
  return result;
}

emscripten::val vertex2d_to_js_object(Dwg_Entity_VERTEX_2D* vertex) {
  emscripten::val vertex_obj = emscripten::val::object();
  vertex_obj.set("flag", vertex->flag);
  vertex_obj.set("point", point3d_to_js_object(reinterpret_cast<dwg_point_3d*>(&(vertex->point))));
  vertex_obj.set("start_width", vertex->start_width);
  vertex_obj.set("end_width", vertex->end_width);
  vertex_obj.set("bulge", vertex->bulge);
  vertex_obj.set("tangent_dir", vertex->tangent_dir);
  return vertex_obj;
}

emscripten::val dwg_entity_polyline_2d_get_vertices_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  emscripten::val result = emscripten::val::object();

  int error = 0;
  if (obj && obj->fixedtype == DWG_TYPE_POLYLINE_2D) {
    BITCODE_BL i;
    Dwg_Data *dwg = obj->parent;
    Dwg_Entity_POLYLINE_2D *_obj = obj->tio.entity->tio.POLYLINE_2D;
    BITCODE_BL num_points
        = dwg_object_polyline_2d_get_numpoints (obj, &error);
    Dwg_Entity_VERTEX_2D *vertex = NULL;
    dwg_point_2d *ptx;

    if (!num_points || error) {
      result.set("success", false);
      result.set("message", std::string("Failed to get the number of vertices!"));
      return result;
    }

    emscripten::val vertices_obj = emscripten::val::array();
    if (dwg->header.version >= R_2004) {
      for (i = 0; i < num_points; i++) {
        Dwg_Object *vobj = dwg_ref_object (dwg, _obj->vertex[i]);
        if (vobj && vobj->fixedtype == DWG_TYPE_VERTEX_2D
            && (vertex = dwg_object_to_VERTEX_2D (vobj))) {
          emscripten::val vertex_obj = vertex2d_to_js_object(vertex);
          vertices_obj.call<void>("push", vertex_obj);
        } else {
          result.set("success", false);
          result.set("message", std::string("Not all of vertices returned!"));
        }
      }
      result.set("data", vertices_obj);
    }
    // iterate over first_vertex - last_vertex
    else if (dwg->header.version >= R_13b1) {
      Dwg_Object *vobj = dwg_ref_object (dwg, _obj->first_vertex);
      Dwg_Object *vlast = dwg_ref_object (dwg, _obj->last_vertex);
      if (!vobj) {
        result.set("success", false);
        result.set("message", std::string("Failed to get points!"));
      } else {
        i = 0;
        do {
          if (vobj->fixedtype == DWG_TYPE_VERTEX_2D
              && (vertex = dwg_object_to_VERTEX_2D (vobj))) {
            emscripten::val vertex_obj = vertex2d_to_js_object(vertex);
            vertices_obj.call<void>("push", vertex_obj);
            i++;
            if (i > num_points) {
              result.set("success", false);
              result.set("message", std::string("Index error! Exceed the number of vertices!"));
              break;
            }
          } else {
            result.set("success", false);
            result.set("message", std::string("Not all of vertices returned!"));
          }
          /* Stop after vlast. Advancing first skipped that vertex. */
          if (vlast && vobj == vlast)
            break;
        } while ((vobj = dwg_next_object (vobj)));
        result.set("data", vertices_obj);
      }
    }
    else { // <r13: iterate over vertices until seqend
      Dwg_Object *vobj = (Dwg_Object *)obj;
      i = 0;
      while ((vobj = dwg_next_object (vobj))
              && vobj->fixedtype != DWG_TYPE_SEQEND) {
        if (vobj->fixedtype == DWG_TYPE_VERTEX_2D
            && (vertex = dwg_object_to_VERTEX_2D (vobj))) {
          emscripten::val vertex_obj = vertex2d_to_js_object(vertex);
          vertices_obj.call<void>("push", vertex_obj);
          i++;
          if (i > num_points) {
            result.set("success", false);
            result.set("message", std::string("Index error! Exceed the number of vertices!"));
            break;
          }
        } else {
          result.set("success", false);
          result.set("message", std::string("Not all of vertices returned!"));
        }
      }
      result.set("data", vertices_obj);
    }
  } else {
    result.set("success", false);
    result.set("message", "Null pointer passed or object isn't a 2d poyline!");
  }
  return result;
}

// Returns { subdivisionLevel, vertices: Float64Array(x,y,z...), faces: Uint32Array }
// for one MESH (subdivision mesh). `faces` is the DXF 90 list: for each face
// the vertex count followed by that many vertex indices.
//
// LibreDWG stores DXF 71 (mesh version, typically 2) in `dlevel` and DXF 91
// (subdivision level) in `num_subdiv_vertex` — that name is historical; it is
// not a vertex count. See src/dwg2.spec MESH.
emscripten::val dwg_entity_mesh_get_data_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  emscripten::val result = emscripten::val::object();
  if (!obj || obj->fixedtype != DWG_TYPE_MESH || !obj->tio.entity
      || !obj->tio.entity->tio.MESH) {
    result.set("success", false);
    result.set("message", std::string("Null pointer passed or object isn't a mesh!"));
    return result;
  }
  Dwg_Entity_MESH *_obj = obj->tio.entity->tio.MESH;
  if (_obj->num_vertex > (SIZE_MAX / 3)) {
    result.set("success", false);
    result.set("message", std::string("MESH vertex count overflows the typed array size!"));
    return result;
  }

  emscripten::val vertices = emscripten::val::global("Float64Array").new_((size_t)_obj->num_vertex * 3);
  for (BITCODE_BL i = 0; _obj->vertex && i < _obj->num_vertex; i++) {
    vertices.set((size_t)i * 3, _obj->vertex[i].x);
    vertices.set((size_t)i * 3 + 1, _obj->vertex[i].y);
    vertices.set((size_t)i * 3 + 2, _obj->vertex[i].z);
  }
  emscripten::val faces = emscripten::val::global("Uint32Array").new_((size_t)_obj->num_faces);
  for (BITCODE_BL i = 0; _obj->faces && i < _obj->num_faces; i++)
    faces.set((size_t)i, (unsigned int)_obj->faces[i]);

  result.set("success", true);
  result.set("subdivisionLevel", (unsigned int)_obj->num_subdiv_vertex);
  result.set("vertices", vertices);
  result.set("faces", faces);
  return result;
}

// Returns { success, points: Float64Array(x,y,z...), faces: Int32Array(i0,i1,i2,i3...) }
// for one POLYLINE_PFACE (polyface mesh). A polyface mesh owns two kinds of
// vertex records: point vertices, then face records of four vertex indices.
// Face indices are signed and 1-based as stored in the file: 0 marks an unused
// slot and a negative value marks a hidden edge.
emscripten::val dwg_entity_polyline_pface_get_mesh_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  emscripten::val result = emscripten::val::object();
  if (!obj || obj->fixedtype != DWG_TYPE_POLYLINE_PFACE || !obj->parent
      || !obj->tio.entity || !obj->tio.entity->tio.POLYLINE_PFACE) {
    result.set("success", false);
    result.set("message", std::string("Null pointer passed or object isn't a polyface mesh!"));
    return result;
  }

  Dwg_Data *dwg = obj->parent;
  Dwg_Entity_POLYLINE_PFACE *_obj = obj->tio.entity->tio.POLYLINE_PFACE;
  std::vector<Dwg_Object *> vobjs;
  if (dwg->header.version >= R_2004) {
    for (BITCODE_BL i = 0; _obj->vertex && i < _obj->num_owned; i++) {
      Dwg_Object *vobj = dwg_ref_object (dwg, _obj->vertex[i]);
      if (vobj)
        vobjs.push_back (vobj);
    }
  } else if (dwg->header.version >= R_13b1) {
    Dwg_Object *vobj = dwg_ref_object (dwg, _obj->first_vertex);
    Dwg_Object *vlast = dwg_ref_object (dwg, _obj->last_vertex);
    /* Also stop at SEQEND: with an unresolved last_vertex the walk would
       otherwise run on and collect the vertices of later polyface meshes. */
    while (vobj && vobj->fixedtype != DWG_TYPE_SEQEND) {
      vobjs.push_back (vobj);
      /* Stop after vlast. Advancing first would skip that vertex. */
      if (vlast && vobj == vlast)
        break;
      vobj = dwg_next_object (vobj);
    }
  } else {
    Dwg_Object *vobj = obj;
    while ((vobj = dwg_next_object (vobj)) && vobj->fixedtype != DWG_TYPE_SEQEND)
      vobjs.push_back (vobj);
  }

  std::vector<double> points;
  std::vector<int> faces;
  for (Dwg_Object *vobj : vobjs) {
    if (!vobj->tio.entity)
      continue;
    if (vobj->fixedtype == DWG_TYPE_VERTEX_PFACE && vobj->tio.entity->tio.VERTEX_PFACE) {
      Dwg_Entity_VERTEX_PFACE *v = vobj->tio.entity->tio.VERTEX_PFACE;
      points.push_back (v->point.x);
      points.push_back (v->point.y);
      points.push_back (v->point.z);
    } else if (vobj->fixedtype == DWG_TYPE_VERTEX_PFACE_FACE
               && vobj->tio.entity->tio.VERTEX_PFACE_FACE) {
      Dwg_Entity_VERTEX_PFACE_FACE *f = vobj->tio.entity->tio.VERTEX_PFACE_FACE;
      for (int k = 0; k < 4; k++)
        faces.push_back (f->vertind[k]);
    }
  }

  emscripten::val points_arr = emscripten::val::global("Float64Array").new_(points.size());
  for (size_t i = 0; i < points.size(); i++)
    points_arr.set(i, points[i]);
  emscripten::val faces_arr = emscripten::val::global("Int32Array").new_(faces.size());
  for (size_t i = 0; i < faces.size(); i++)
    faces_arr.set(i, faces[i]);

  result.set("success", true);
  result.set("points", points_arr);
  result.set("faces", faces_arr);
  return result;
}

emscripten::val dwg_entity_block_header_get_preview_wrapper(Dwg_Object_Object_Ptr obj_ptr) {
  Dwg_Object_BLOCK_HEADER* block_header = reinterpret_cast<Dwg_Object_BLOCK_HEADER*>(obj_ptr);
  emscripten::val result = emscripten::val::object();
  if (block_header) {
    result.set("data", dwg_ptr_to_unsigned_char_array(block_header->preview, block_header->preview_size));
  } else {
    result.set("success", false);
    result.set("message", "Null pointer passed!");
  }
  return result;
}

emscripten::val dwg_entity_get_preview_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  emscripten::val result = emscripten::val::object();
  if (!obj || obj->supertype != DWG_SUPERTYPE_ENTITY) {
    result.set("success", false);
    result.set("message", "Null pointer or not an entity!");
    return result;
  }
  Dwg_Object_Entity* ent = obj->tio.entity;
  if (!ent || !ent->preview || ent->preview_size <= 0) {
    result.set("success", true);
    result.set("data", emscripten::val::null());
    return result;
  }
  result.set("success", true);
  result.set("size", ent->preview_size);
  result.set("data", dwg_ptr_to_unsigned_char_array((unsigned char*)ent->preview,
                                                    ent->preview_size));
  return result;
}

emscripten::val dwg_entity_proxy_entity_get_entity_data_wrapper(uintptr_t ent_tio_ptr) {
  Dwg_Entity_PROXY_ENTITY* proxy =
      reinterpret_cast<Dwg_Entity_PROXY_ENTITY*>(ent_tio_ptr);
  emscripten::val result = emscripten::val::object();
  if (!proxy) {
    result.set("success", false);
    result.set("message", "Null pointer passed!");
    return result;
  }
  size_t size = proxy->data_size;
  if (size == 0 && proxy->data_numbits > 0) {
    size = (proxy->data_numbits + 7) / 8;
  }
  result.set("success", true);
  result.set("size", static_cast<BITCODE_BL>(size));
  result.set("numbits", proxy->data_numbits);
  if (!proxy->data || size == 0) {
    result.set("data", emscripten::val::null());
    return result;
  }
  result.set("data", dwg_ptr_to_unsigned_char_array(proxy->data, size));
  return result;
}

/**
 * OLEFRAME/OLE2FRAME store binary payloads in BITCODE_TF with an explicit
 * data_size. The generic dynapi TF path truncates at the first NUL via
 * std::string, so expose sized copies for these entities.
 */
static emscripten::val dwg_entity_ole_get_data_common(BITCODE_TF data,
                                                     BITCODE_BL data_size) {
  emscripten::val result = emscripten::val::object();
  result.set("success", true);
  result.set("size", data_size);
  if (!data || data_size == 0) {
    result.set("data", emscripten::val::null());
    return result;
  }
  result.set("data", dwg_ptr_to_unsigned_char_array(data, data_size));
  return result;
}

emscripten::val dwg_entity_ole2frame_get_data_wrapper(uintptr_t ent_tio_ptr) {
  Dwg_Entity_OLE2FRAME* ole =
      reinterpret_cast<Dwg_Entity_OLE2FRAME*>(ent_tio_ptr);
  if (!ole) {
    emscripten::val result = emscripten::val::object();
    result.set("success", false);
    result.set("message", "Null pointer passed!");
    return result;
  }
  return dwg_entity_ole_get_data_common(ole->data, ole->data_size);
}

emscripten::val dwg_entity_oleframe_get_data_wrapper(uintptr_t ent_tio_ptr) {
  Dwg_Entity_OLEFRAME* ole =
      reinterpret_cast<Dwg_Entity_OLEFRAME*>(ent_tio_ptr);
  if (!ole) {
    emscripten::val result = emscripten::val::object();
    result.set("success", false);
    result.set("message", "Null pointer passed!");
    return result;
  }
  return dwg_entity_ole_get_data_common(ole->data, ole->data_size);
}

emscripten::val dwg_entity_polyline_3d_get_numpoints_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  int error = 0;
  auto numpoints = dwg_object_polyline_3d_get_numpoints(obj, &error);

  emscripten::val result = emscripten::val::object();
  result.set("error", error);
  result.set("data", numpoints);
  return result;
}

emscripten::val dwg_entity_polyline_3d_get_points_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  int error = 0;
  auto numpoints = dwg_object_polyline_3d_get_numpoints(obj, &error);
  if (error != 0) {
    emscripten::val result = emscripten::val::object();
    result.set("success", false);
    result.set("message", std::string("Failed to get the number of points!"));
    result.set("data", numpoints);
    return result;
  }
  
  auto points = dwg_object_polyline_3d_get_points(obj, &error);
  if (error != 0) {
    emscripten::val result = emscripten::val::object();
    result.set("success", false);
    result.set("message", std::string("Failed to get points!"));
    emscripten::val points_obj = emscripten::val::array();
    for (int i = 0; i < numpoints; ++i) {
        points_obj.call<void>("push", point3d_to_js_object(&points[i]));
    }
    result.set("data", points_obj);
    return result;
  }

  emscripten::val result = emscripten::val::object();
  emscripten::val points_obj = emscripten::val::array();
  for (int index = 0; index < numpoints; ++index) {
    auto point = points[index];
    emscripten::val point_obj = point3d_to_js_object(&point);
    points_obj.call<void>("push", point_obj);
  }

  result.set("success", true);
  result.set("data", points_obj);
  free(points);
  return result;
}

emscripten::val vertex3d_to_js_object(Dwg_Entity_VERTEX_3D* vertex) {
  emscripten::val vertex_obj = emscripten::val::object();
  vertex_obj.set("flag", vertex->flag);
  vertex_obj.set("point", point3d_to_js_object(reinterpret_cast<dwg_point_3d*>(&(vertex->point))));
  return vertex_obj;
}

emscripten::val dwg_entity_polyline_3d_get_vertices_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  emscripten::val result = emscripten::val::object();

  int error = 0;
  if (obj && obj->fixedtype == DWG_TYPE_POLYLINE_3D) {
    BITCODE_BL i;
    Dwg_Data *dwg = obj->parent;
    Dwg_Entity_POLYLINE_3D *_obj = obj->tio.entity->tio.POLYLINE_3D;
    BITCODE_BL num_points
        = dwg_object_polyline_3d_get_numpoints (obj, &error);
    Dwg_Entity_VERTEX_3D *vertex = NULL;
    dwg_point_3d *ptx;

    if (!num_points || error) {
      result.set("success", false);
      result.set("message", std::string("Failed to get the number of vertices!"));
      return result;
    }

    emscripten::val vertices_obj = emscripten::val::array();
    if (dwg->header.version >= R_2004) {
      for (i = 0; i < num_points; i++) {
        Dwg_Object *vobj = dwg_ref_object (dwg, _obj->vertex[i]);
        if (vobj && vobj->fixedtype == DWG_TYPE_VERTEX_3D
            && (vertex = dwg_object_to_VERTEX_3D (vobj))) {
          emscripten::val vertex_obj = vertex3d_to_js_object(vertex);
          vertices_obj.call<void>("push", vertex_obj);
        } else {
          result.set("success", false);
          result.set("message", std::string("Not all of vertices returned!"));
        }
      }
      result.set("data", vertices_obj);
    }
    // iterate over first_vertex - last_vertex
    else if (dwg->header.version >= R_13b1) {
      Dwg_Object *vobj = dwg_ref_object (dwg, _obj->first_vertex);
      Dwg_Object *vlast = dwg_ref_object (dwg, _obj->last_vertex);
      if (!vobj) {
        result.set("success", false);
        result.set("message", std::string("Failed to get points!"));
      } else {
        i = 0;
        do {
          if (vobj->fixedtype == DWG_TYPE_VERTEX_3D
              && (vertex = dwg_object_to_VERTEX_3D (vobj))) {
            emscripten::val vertex_obj = vertex3d_to_js_object(vertex);
            vertices_obj.call<void>("push", vertex_obj);
            i++;
            if (i > num_points) {
              result.set("success", false);
              result.set("message", std::string("Index error! Exceed the number of vertices!"));
              break;
            }
          } else {
            result.set("success", false);
            result.set("message", std::string("Not all of vertices returned!"));
          }
          /* Stop after vlast. Advancing first skipped that vertex. */
          if (vlast && vobj == vlast)
            break;
        } while ((vobj = dwg_next_object (vobj)));
        result.set("data", vertices_obj);
      }
    }
    else { // <r13: iterate over vertices until seqend
      Dwg_Object *vobj = (Dwg_Object *)obj;
      i = 0;
      while ((vobj = dwg_next_object (vobj))
              && vobj->fixedtype != DWG_TYPE_SEQEND) {
        if (vobj->fixedtype == DWG_TYPE_VERTEX_3D
            && (vertex = dwg_object_to_VERTEX_3D (vobj))) {
          emscripten::val vertex_obj = vertex3d_to_js_object(vertex);
          vertices_obj.call<void>("push", vertex_obj);
          i++;
          if (i > num_points) {
            result.set("success", false);
            result.set("message", std::string("Index error! Exceed the number of vertices!"));
            break;
          }
        } else {
          result.set("success", false);
          result.set("message", std::string("Not all of vertices returned!"));
        }
      }
      result.set("data", vertices_obj);
    }
  } else {
    result.set("success", false);
    result.set("message", "Null pointer passed or object isn't a 3d poyline!");
  }
  return result;
}

emscripten::val dwg_entity_insert_get_attribs_wrapper(Dwg_Object_Entity_Ptr obj_ptr) {
  emscripten::val result = emscripten::val::object();
  emscripten::val attribs = emscripten::val::array();
  result.set("data", attribs);

  if (!obj_ptr) {
    return result;
  }

  // INSERT and MINSERT share the leading fields up to num_owned, but MINSERT
  // stores num_cols/num_rows/col_spacing/row_spacing before the attrib
  // handles. Reading a MINSERT through Dwg_Entity_INSERT would take its
  // attribs/first_attrib/last_attrib from the wrong offsets.
  int error = 0;
  Dwg_Object *obj = dwg_ent_generic_to_object(
      reinterpret_cast<const void *>(obj_ptr), &error);
  if (error || !obj) {
    return result;
  }

  BITCODE_B has_attribs;
  BITCODE_BL num_owned;
  BITCODE_H *owned;
  BITCODE_H first_attrib;
  BITCODE_H last_attrib;
  if (obj->fixedtype == DWG_TYPE_MINSERT) {
    Dwg_Entity_MINSERT *ent = reinterpret_cast<Dwg_Entity_MINSERT *>(obj_ptr);
    has_attribs = ent->has_attribs;
    num_owned = ent->num_owned;
    owned = ent->attribs;
    first_attrib = ent->first_attrib;
    last_attrib = ent->last_attrib;
  } else if (obj->fixedtype == DWG_TYPE_INSERT) {
    Dwg_Entity_INSERT *ent = reinterpret_cast<Dwg_Entity_INSERT *>(obj_ptr);
    has_attribs = ent->has_attribs;
    num_owned = ent->num_owned;
    owned = ent->attribs;
    first_attrib = ent->first_attrib;
    last_attrib = ent->last_attrib;
  } else {
    return result;
  }

  if (!has_attribs) {
    return result;
  }

  Dwg_Object *o;

  // R_2004a+ storage: owned handle vector. AC1018+ DWGs use this path.
  if (num_owned > 0 && owned) {
    for (BITCODE_BL j = 0; j < num_owned; j++) {
      o = owned[j] ? owned[j]->obj : NULL;
      if (o && o->fixedtype == DWG_TYPE_ATTRIB) {
        attribs.call<void>("push", reinterpret_cast<uintptr_t>(o));
      }
    }
    return result;
  }

  // R_13b1..R_2000 storage: linked list walk from first_attrib to last_attrib.
  // AC1015 (R_2000) DWGs never populate num_owned/attribs[] — the attribs are
  // reachable only as consecutive objects between first_attrib and last_attrib.
  if (first_attrib && first_attrib->obj) {
    Dwg_Object *first = first_attrib->obj;
    Dwg_Object *last  = last_attrib ? last_attrib->obj : NULL;
    o = first;
    // Safety cap to avoid runaway loops on corrupt files.
    for (unsigned int guard = 0; o && guard < 100000; guard++) {
      if (o->fixedtype == DWG_TYPE_ATTRIB) {
        attribs.call<void>("push", reinterpret_cast<uintptr_t>(o));
      }
      if (o == last) break;
      o = dwg_next_object(o);
    }
  }

  return result;
}

EMSCRIPTEN_BINDINGS(libredwg_dwg_entity) {
  DEFINE_FUNC(dwg_object_get_acds_sab);
  DEFINE_FUNC(dwg_entity_owner);
  DEFINE_FUNC(dwg_entity_polyline_2d_get_numpoints);
  DEFINE_FUNC(dwg_entity_polyline_2d_get_points);
  DEFINE_FUNC(dwg_entity_polyline_2d_get_vertices);
  DEFINE_FUNC(dwg_entity_mesh_get_data);
  DEFINE_FUNC(dwg_entity_polyline_pface_get_mesh);
  DEFINE_FUNC(dwg_entity_polyline_3d_get_numpoints);
  DEFINE_FUNC(dwg_entity_polyline_3d_get_points);
  DEFINE_FUNC(dwg_entity_polyline_3d_get_vertices);
  DEFINE_FUNC(dwg_entity_block_header_get_preview);
  DEFINE_FUNC(dwg_entity_get_preview);
  DEFINE_FUNC(dwg_entity_proxy_entity_get_entity_data);
  DEFINE_FUNC(dwg_entity_ole2frame_get_data);
  DEFINE_FUNC(dwg_entity_oleframe_get_data);
  DEFINE_FUNC(dwg_entity_insert_get_attribs);
}

emscripten::val dwg_object_dictionary_get_texts_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  if (obj && obj->fixedtype == DWG_TYPE_DICTIONARY) {
    Dwg_Object_DICTIONARY* dict = obj->tio.object->tio.DICTIONARY;
    // DICTIONARY.texts is BITCODE_T* (version-dependent), not BITCODE_TU*.
    // Pre-R2007 DWGs store codepage/UTF-8 C strings; R2007+ stores UCS-2LE.
    // Always decoding as TU turns e.g. "Model" / "布局1" into mojibake
    // (潍敤l / 벲횾1) and causes duplicate layout dictionary keys downstream.
    Dwg_Data *dwg = obj->parent;
    const bool is_tu = dwg ? IS_FROM_TU_DWG (dwg) : false;
    emscripten::val jsArray = emscripten::val::array();
    const BITCODE_BL n = dict->numitems;
    for (BITCODE_BL i = 0; i < n; i++) {
      BITCODE_T text = (dict->texts && dict->texts[i]) ? dict->texts[i] : NULL;
      if (!text) {
        jsArray.call<void> ("push", emscripten::val::null());
        continue;
      }
      if (is_tu) {
        char *utf8 = bit_convert_TU ((BITCODE_TU)text);
        if (!utf8) {
          jsArray.call<void> ("push", emscripten::val::null());
        } else {
          jsArray.call<void> ("push", std::string (utf8));
          free (utf8);
        }
      } else {
        // Pre-R2007: convert DWG codepage (e.g. GB2312) to UTF-8 when needed.
        // bit_TV_to_utf8 returns NULL, the original pointer, or a malloc'd copy.
        const BITCODE_RS codepage = dwg ? dwg->header.codepage : 0;
        char *utf8 = bit_TV_to_utf8 (text, codepage);
        if (!utf8) {
          jsArray.call<void> ("push", std::string (text));
        } else {
          jsArray.call<void> ("push", std::string (utf8));
          if (utf8 != text)
            free (utf8);
        }
      }
    }
    emscripten::val result = emscripten::val::object();
    result.set("success", true);
    result.set("data", jsArray);
    return result;
  } else {
    emscripten::val result = emscripten::val::object();
    result.set("success", false);
    result.set("message", std::string("Failed to get dictionary texts!"));
    result.set("data", emscripten::val::array());
    return result;
  }
}

EMSCRIPTEN_BINDINGS(libredwg_dwg_object) {
  DEFINE_FUNC(dwg_object_dictionary_get_texts);
}