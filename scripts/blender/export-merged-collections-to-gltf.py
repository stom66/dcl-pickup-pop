# WhatDo:
#
# Exports collections to glTF with their meshes merged, to cut draw calls.
# Run it from Blender's Text Editor with the source .blend open.
#
# For each export collection, every child collection (and the collection's own
# objects) becomes one mesh: collection instances are realized, modifiers and
# curves are applied, and the parts are joined. A joined mesh still has one
# primitive per material, so draw calls fall to roughly
# (child collections x materials) instead of one or more per placed part.
#
# Settings below also:
# - keep animated or rigged parts as separate objects (KEEP_PREFIXES)
# - export some collections unmerged, such as colliders (NO_MERGE)
# - turn single-sided wall pieces to face the inside of the building, and give
#   walls between two rooms both sides (INWARD_COLLECTIONS, INTERIOR_BOXES)
# - give named meshes both sides (DOUBLE_SIDED_OBJECTS)
# - mark every exported material single-sided, so the renderer culls back
#   faces, except in files listed in DOUBLE_SIDED_FILES. The source materials
#   have backface culling off, which the glTF exporter writes as doubleSided.
# - shrink exported textures to MAX_TEXTURE_SIZE
#
# The source scene is not changed: merged copies go in a temporary collection
# that is removed after each export.

import bpy
import importlib
import json
import os

from mathutils import Vector


# MARK: Settings
OUTPUT_DIR       = "//../gltf/factory"
GLTF_PRESET      = "glTF_NLA_Default"
MAX_TEXTURE_SIZE = 1024

EXPORTS = {
	"_factory-shell"    : "factory-shell",
	"_factory-gantry"   : "factory-gantry",
	"_factory-props"    : "factory-props",
	"_factory-dressing" : "factory-dressing",
	"_factory-colliders": "factory-colliders",
	"_tank-pod"         : "tank-pod",
	"_computer-screen"  : "computer-screen",
}
NO_MERGE             = {"_factory-colliders", "_tank-pod", "_computer-screen"}
KEEP_PREFIXES        = ("fan-unit.",)
DOUBLE_SIDED_OBJECTS = {"cloud-vent"}
# The pod has no glass in the model, so the inside of its cap shows through
DOUBLE_SIDED_FILES   = {"tank-pod"}
INWARD_COLLECTIONS   = {"shell-walls"}

# Interior spaces as (min x, min y, min z, max x, max y, max z) in Blender units
INTERIOR_BOXES = [
	(-62.5, 1.5, 0.0, 62.5, 62.5, 17.4),	# main hall
	(62.5, 9.45, 0.0, 94.55, 54.55, 17.4),	# side room
]
PROBE_DISTANCE = 2.5


# MARK: is_inside
def is_inside(point: Vector) -> bool:
	"""
	Returns True when the point is inside one of the INTERIOR_BOXES.
	"""
	for x0, y0, z0, x1, y1, z1 in INTERIOR_BOXES:
		if x0 < point.x < x1 and y0 < point.y < y1 and z0 < point.z < z1:
			return True
	return False


# MARK: facing_direction
def facing_direction(mesh: bpy.types.Mesh) -> Vector:
	"""
	Returns the main horizontal direction the faces of a world-space mesh point to.
	"""
	total = Vector((0, 0, 0))
	for poly in mesh.polygons:
		normal = poly.normal
		if abs(normal.z) < 0.5:
			total += normal * poly.area
	axis = 0 if abs(total.x) >= abs(total.y) else 1
	out  = Vector((0, 0, 0))
	out[axis] = 1 if total[axis] > 0 else -1
	return out


# MARK: flip_mesh
def flip_mesh(mesh: bpy.types.Mesh) -> None:
	"""
	Reverses the winding of every face, and the custom normals if the mesh has any.
	"""
	custom = None
	if mesh.has_custom_normals:
		custom = [Vector(loop.normal) for loop in mesh.loops]
	mesh.flip_normals()
	if custom is not None:
		# flip_normals reverses each face's corners, so read them back in reverse
		flipped = [None] * len(mesh.loops)
		for poly in mesh.polygons:
			start = poly.loop_start
			count = poly.loop_total
			for i in range(count):
				src = start + ((count - i) % count)
				flipped[start + i] = -custom[src]
		mesh.normals_split_custom_set(flipped)


# MARK: add_back_faces
def add_back_faces(obj: bpy.types.Object) -> bpy.types.Object:
	"""
	Adds a flipped copy of the object, linked to the same collections, and returns it.
	"""
	copy      = obj.copy()
	copy.data = obj.data.copy()
	for coll in obj.users_collection:
		coll.objects.link(copy)
	flip_mesh(copy.data)
	return copy


# MARK: fix_wall
def fix_wall(
	obj  : bpy.types.Object,
	stats: dict
) -> list:
	"""
	Turns a single-sided wall piece toward the inside. Returns the objects that make it up.
	"""
	mesh   = obj.data
	front  = facing_direction(mesh)
	corner = [Vector(v) for v in obj.bound_box]
	centre = sum(corner, Vector()) / 8
	front_in = is_inside(centre + front * PROBE_DISTANCE)
	back_in  = is_inside(centre - front * PROBE_DISTANCE)

	if front_in and back_in:
		stats["double"] += 1
		return [obj, add_back_faces(obj)]
	if back_in and not front_in:
		flip_mesh(mesh)
		stats["flipped"] += 1
	return [obj]


# MARK: link_with_parents
def link_with_parents(
	obj   : bpy.types.Object,
	target: bpy.types.Collection,
	kept  : set
) -> None:
	"""
	Links an object and its parents into target, once each.
	"""
	while obj and obj.name not in kept:
		kept.add(obj.name)
		target.objects.link(obj)
		obj = obj.parent


# MARK: realize_collection
def realize_collection(
	source: bpy.types.Collection,
	target: bpy.types.Collection,
	stats : dict,
	kept  : set
) -> None:
	"""
	Copies a collection's meshes into target as one joined object per child collection.
	Source objects linked as they are get their names added to kept.
	"""
	depsgraph = bpy.context.evaluated_depsgraph_get()
	buckets   = {child.name: set(o.name for o in child.all_objects) for child in source.children_recursive}
	buckets[source.name] = set(o.name for o in source.objects)

	# Objects listed by name in a deeper child belong to that child
	owner = {}
	for name, members in sorted(buckets.items(), key=lambda item: len(item[1]), reverse=True):
		for member in members:
			owner[member] = name

	parts = {}
	for inst in depsgraph.object_instances:
		top  = inst.parent.original if inst.is_instance else inst.object.original
		name = top.name
		if name not in owner:
			continue

		# Keep rigged and animated parts as they are, with the empties above them
		chain = top
		keep  = False
		while chain:
			if chain.name.startswith(KEEP_PREFIXES):
				keep = True
				break
			chain = chain.parent
		if keep:
			if not inst.is_instance:
				link_with_parents(inst.object.original, target, kept)
			continue

		if inst.object.type not in {'MESH', 'CURVE'}:
			continue

		mesh = bpy.data.meshes.new_from_object(inst.object, preserve_all_data_layers=True, depsgraph=depsgraph)
		mesh.transform(inst.matrix_world)
		if inst.matrix_world.determinant() < 0:
			mesh.flip_normals()
		obj = bpy.data.objects.new(f"{name}-part", mesh)
		target.objects.link(obj)

		bucket = owner[name]
		pieces = [obj]
		if bucket in INWARD_COLLECTIONS:
			pieces = fix_wall(obj, stats)
		elif inst.object.original.name in DOUBLE_SIDED_OBJECTS:
			pieces = [obj, add_back_faces(obj)]
			stats["double"] += 1
		parts.setdefault(bucket, []).extend(pieces)

	# Join each bucket into one object named after its collection
	for bucket, objs in parts.items():
		active = objs[0]
		with bpy.context.temp_override(active_object=active, selected_editable_objects=objs, selected_objects=objs):
			bpy.ops.object.join()
		active.name      = bucket
		active.data.name = bucket
		stats["meshes"] += 1


# MARK: export_target
def export_target(
	collection: bpy.types.Collection,
	file_path : str
) -> None:
	"""
	Exports one collection with the configured preset.
	"""
	util           = importlib.import_module("bl_ext.user_default.asset_exporter.util")
	settings, error = util.read_export_operator_preset(GLTF_PRESET, "gltf")
	if error:
		raise RuntimeError(f"export-merged: export_target: {error}")
	settings.update(
		filepath                             = file_path,
		export_format                        = "GLTF_SEPARATE",
		export_draco_mesh_compression_enable = False,
		use_active_collection                = True,
		use_active_collection_with_nested    = True,
		use_active_scene                     = False,
		use_mesh_edges                       = False,
		use_mesh_vertices                    = False,
		use_renderable                       = False,
		use_selection                        = False,
		use_visible                          = False,
	)
	layer = bpy.context.view_layer.layer_collection.children[collection.name]
	bpy.context.view_layer.active_layer_collection = layer
	bpy.ops.export_scene.gltf(**settings)


# MARK: make_single_sided
def make_single_sided(file_path: str) -> int:
	"""
	Clears doubleSided on every material in an exported .gltf. Returns how many changed.
	"""
	with open(file_path, encoding="utf-8") as handle:
		gltf = json.load(handle)
	changed = 0
	for material in gltf.get("materials", []):
		if material.pop("doubleSided", False):
			changed += 1
	if changed:
		with open(file_path, "w", encoding="utf-8", newline="\n") as handle:
			json.dump(gltf, handle, indent=1)
	return changed


# MARK: shrink_textures
def shrink_textures(folder: str) -> list:
	"""
	Scales every PNG in folder down to MAX_TEXTURE_SIZE. Returns the files changed.
	"""
	changed = []
	if not os.path.isdir(folder):
		return changed
	for name in sorted(os.listdir(folder)):
		if not name.lower().endswith(".png"):
			continue
		path  = os.path.join(folder, name)
		image = bpy.data.images.load(path, check_existing=False)
		w, h  = image.size
		if max(w, h) > MAX_TEXTURE_SIZE:
			scale = MAX_TEXTURE_SIZE / max(w, h)
			image.scale(max(1, round(w * scale)), max(1, round(h * scale)))
			image.save()
			changed.append(name)
		bpy.data.images.remove(image)
	return changed


# MARK: main
def main() -> dict:
	"""
	Exports every collection in EXPORTS and returns a summary.
	"""
	if bpy.context.mode != 'OBJECT':
		bpy.ops.object.mode_set(mode='OBJECT')

	out_dir = bpy.path.abspath(OUTPUT_DIR)
	summary = {}
	for coll_name, file_name in EXPORTS.items():
		source = bpy.data.collections.get(coll_name)
		if source is None:
			print(f"export-merged: main: missing collection {coll_name}")
			continue
		file_path = os.path.join(out_dir, file_name + ".gltf")

		if coll_name in NO_MERGE:
			export_target(source, file_path)
			summary[file_name] = "exported unmerged"
			if file_name not in DOUBLE_SIDED_FILES:
				make_single_sided(file_path)
			continue

		target = bpy.data.collections.new("__export_" + file_name)
		bpy.context.scene.collection.children.link(target)
		stats = {"meshes": 0, "flipped": 0, "double": 0}
		kept  = set()
		try:
			realize_collection(source, target, stats, kept)
			export_target(target, file_path)
			if file_name not in DOUBLE_SIDED_FILES:
				stats["single_sided"] = make_single_sided(file_path)
		finally:
			for obj in list(target.objects):
				if obj.name in kept:
					target.objects.unlink(obj)
					continue
				mesh = obj.data
				bpy.data.objects.remove(obj)
				if mesh is not None and mesh.users == 0:
					bpy.data.meshes.remove(mesh)
			bpy.data.collections.remove(target)
		summary[file_name] = stats

	summary["textures_resized"] = shrink_textures(os.path.join(out_dir, "tex"))
	return summary


result = main()
print(f"export-merged: main: {result}")
