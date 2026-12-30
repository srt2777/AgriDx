"""Rebuild the original, unbranded campus display models with Blender 4.3.
Run from the repository root. See tools/blender/HALL.md for sources, scales
and limitations. Blender axes: X lateral, -Y forward, Z up. Input in metres.
One root per inspectable assembly, with child meshes for articulated parts.
"""
import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True

import hall_geometry as geometry
from hall_geometry import ARTICULATED, INDEX, Y, Z, part
from hall_grain import grain_combine
from hall_field import drone, terminal, rover
from hall_studio import bake_visibility, palette, studio
from hall_vehicle import tractor
from hall_harvest import combine
from hall_seeding import drill, planter

MATERIALS = {}


def create_meshes():
    result = []
    for key, (verts, faces, slots, smooth) in INDEX.items():
        mesh = bpy.data.meshes.new(key)
        mesh.from_pydata(verts, [], faces)
        tables = list(dict.fromkeys(slots))
        for name in tables:
            mesh.materials.append(MATERIALS[name])
        for face, slot, interpolation in zip(mesh.polygons, slots, smooth):
            face.material_index = tables.index(slot)
            face.use_smooth = interpolation
        # Each generated shell is closed. Reorient mirrored surfaces before
        # exporting to viewers with backface culling and recalculate normals.
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        assert not mesh.validate(verbose=True), key
        # Preserve the planar breaks on rims, louvres and machined flanges.
        mesh.update()
        mesh.set_sharp_from_angle(angle=math.radians(47))
        obj = bpy.data.objects.new(key, mesh)
        bpy.context.collection.objects.link(obj)
        result.append(obj)
    return result


def bounds(objects):
    corners = [o.matrix_world @ Vector(v) for o in objects for v in o.bound_box]
    return (Vector([op(v[i] for v in corners) for i in range(3)]) for op in (min,max))


def root_name(obj):
    return ARTICULATED.get(obj.name, obj.name)


def by_assembly(objects):
    groups = {}
    for obj in objects:
        groups.setdefault(root_name(obj), []).append(obj)
    return groups


def fit(objects, target):
    bpy.context.view_layer.update()
    lo,hi = bounds(objects)
    extent, center = hi-lo,(hi+lo)*.5
    center.z = lo.z
    stretch = Vector([target[i]/extent[i] if target[i] else 1. for i in range(3)])
    trans = Matrix.Diagonal((*stretch,1)) @ Matrix.Translation(-center)
    # A tyre, its rim and its fender must receive the *same* correction
    # about one station, including on variants that have different heights.
    centres = {}
    for name, group in by_assembly(objects).items():
        if name in ('front','rear','tracks','reel') and (target[1] or target[2]):
            ys = [v[1] for obj in group for v in obj.bound_box]
            centres[name] = (max(ys) + min(ys)) * .5
    for obj in objects:
        # Keep circular profiles circular when fitting two different
        # external dimensions. The axle station stays at the same point.
        matrix = trans
        if root_name(obj) in centres:
            y = centres[root_name(obj)]
            matrix = (trans @ Matrix.Translation(Y*y) @
                      Matrix.Diagonal((1,stretch.z/stretch.y,1,1)) @ Matrix.Translation(-Y*y))
        obj.data.transform(matrix)
        obj.data.update()
    bpy.context.view_layer.update()
    lo,hi = bounds(objects)
    print("extents", tuple(round(v, 5) for v in hi-lo), "scale", tuple(round(v,4) for v in stretch), flush=True)
    return hi-lo


MODELS = {
    'd1': (drone, ("e7e8df","e9eeeb","f5a12c"), (0,0,.9)),
    'd2': (terminal, ("236552","245447","e9ac32"), (0,0,0)),
    'd3': (rover, ("efb922","4a4e50","f4c621"), (0,0,0)),
    'b1': (drill, ("b9382a","e2dcd0","f5c451"), (0,0,0)),
    'b3': (planter, ("24833e","fac328","f6c31e"), (0,0,0)),
    'c1': (lambda: combine(tracked=True), ("ea612b","eeeeea","f1bf40"), (2.42,5.19,2.8)),
    'c2': (grain_combine, ("24813b","f9c523","f6c321"), (0,0,0)),
    'c3': (combine, ("c82b21","e9b51d","f3b738"), (3.08,6.8,3.44)),
    # X width, Y length, Z roof height. Zero means retain the modelled
    # envelope. The four tractors have fixed axle positions and matching
    # overhangs, so no length scaling is needed.
    'a1': (lambda: tractor(wheelbase=2.928, length=5.43, wheel_track=2., front_track=1.904,
                           fender=.75, style=0),
           ("c43e26","e3e4d5","eda635"), (2.75,0,3.13)),
    # 6M-2104(G4), MR47, OMAL249104 pp. 10-1, 80-10 and 500A-1.
    # Nominal tire radii from the paired sizes, not the SRI indices.
    'a2': (lambda: tractor(wheelbase=2.8, wheel_track=1.97, front_radius=.732,
                           rear_radius=.9559, mr47=True),
           ("23843b","f9c621","edbd38"), (2.806,0,0)),
    # The CVT comparison uses the Lovol P2404-7V catalogue, with a
    # listed 2.0 m front track and the same setting within the rear range.
    'a3': (lambda: tractor(wheelbase=2.975, length=5.71, wheel_track=2., front_track=2.,
                           fender=.73, rear_radius=.994, front_radius=.761, style=2),
           ("147653","e2e3df","d2dc30"), (2.73,0,3.2)),
    # Weichai Power 5RP table. The separate group catalogue gives 2.730 m.
    'b2': (lambda: tractor(wheelbase=2.74, length=5.4, rear_radius=.933, front_radius=.712,
                           wheel_track=1.736, front_track=1.734, fender=.564, style=1),
           ("2964aa","e0dfcf","ecb44b"), (2.3,0,3.2)),
}


def build(key, out, args):
    geometry.FINE = args.precision
    if geometry.FINE and key != 'a2':
        raise ValueError('The close inspection geometry applies to 6M-2104 only.')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    INDEX.clear()
    ARTICULATED.clear()
    MATERIALS.clear()
    builder, colors, target = MODELS[key]
    palette(MATERIALS, *colors)
    part('frame')
    builder()
    objects = create_meshes()
    lengths = {'a1': 5.43, 'a2': 5.58, 'a3': 5.71, 'b2': 5.4}
    if key in lengths or key in ("c1", "c2", "c3"):
        # Seat both tread patterns on the plane without deforming the wheels.
        for name, group in by_assembly(objects).items():
            if name in ('front', 'rear', 'tracks'):
                floor = min(v.co.z for obj in group for v in obj.data.vertices)
                for obj in group:
                    obj.data.transform(Matrix.Translation(-Z * floor))
                    obj.data.update()
    if key == "b3":
        tyre = next(o for o in objects if o.name == "wheel")
        tyre.data.transform(Matrix.Translation(-Z * min(v.co.z for v in tyre.data.vertices)))
        tyre.data.update()
    extent = fit(objects,target)
    fixed = {"b1": (4.2, 2.74, 1.25), "d2": (.45, .162, .3735), "d3": (.698, .99, 1.074)}
    if key in fixed:
        assert (extent-Vector(fixed[key])).length < .0001, extent
    if key in lengths:
        assert (extent - Vector((target[0], lengths[key], target[2] or 3.05))).length < .0001, extent
    scene.frame_set(1)
    count = 0
    for obj in objects:
        obj.data.calc_loop_triangles()
        count += len(obj.data.loop_triangles)
        if obj.name in ARTICULATED:
            obj.parent = scene.objects[root_name(obj)]
        else:
            obj["assembly"] = obj.name
    print("MESH",key,"triangles",count,"objects",len(objects),flush=True)
    if not args.poster_only:
        if args.rays > 0:
            bake_visibility(objects, extent, args.rays)
        bpy.ops.export_scene.gltf(filepath=str(out/(key+'.glb')), export_format='GLB',
                                  export_extras=True, export_yup=True, export_animations=False,
                                  export_vertex_color='ACTIVE',
                                  export_texcoords=False, export_tangents=False, export_normals=True)
    if args.render or args.poster_only:
        studio(scene, extent, out / (key + '.png'), MATERIALS, args.samples, args.width)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, default=ROOT / 'tmp' / 'hall')
    parser.add_argument('--models', nargs='+', choices=list(MODELS), default=list(MODELS))
    parser.add_argument('--precision', action='store_true', help='6M-2104 high-detail interactive model')
    parser.add_argument('--rays', type=int, default=48, help='ambient visibility rays per vertex, 0 for geometry checks')
    parser.add_argument('--render', action='store_true')
    parser.add_argument('--poster-only', action='store_true')
    parser.add_argument('--samples', type=int, default=12)
    parser.add_argument('--width', type=int, default=800)
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    args.out.mkdir(parents=True, exist_ok=True)
    for name in args.models:
        build(name, args.out.resolve(), args)
