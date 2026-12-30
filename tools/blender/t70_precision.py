"""Build the interactive, high-detail T70 from the supplied exhibit.

Blender axes here are +X forward, +Y left and +Z up. Coordinates use
the supplied scan's arbitrary scale, NOT metres. Fitted parts illustrate
shape only and do not specify tread, fastener type or mounting dimensions.
This exports a 3D mesh and never runs a still-image renderer.
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import hall_geometry as geometry
from build_hall import MATERIALS, ROOT, bounds, create_meshes
from hall_cabin import projector
from hall_geometry import (INDEX, SIGNS, TAU, X, Y, Z, bolt, box, cos, cylinder,
                           disc, lettering, part, ring, sin, skin, spin)
from hall_studio import bake_visibility, palette

SOURCE = ROOT / 'tools/model-sources/t70_parts.glb'


def tyre(hub, out, front):
    # The original scan puts the outer rim lip at radius .106 and the
    # shoulders at axial coordinates ±.086 about each wheel centre.
    profile = [(-.071,.1088),(-.074,.11),(-.078,.113),(-.085,.131),(-.086,.14),
               (-.084,.149),(-.08,.156),(-.073,.16),(-.06,.165),(-.043,.168),
               (-.023,.171),(0,.172),(.023,.171),(.043,.168),(.06,.165),
               (.073,.16),(.08,.156),(.084,.149),(.086,.14),(.085,.131),
               (.078,.113),(.074,.11),(.071,.1088)]
    spin(hub, profile, 'rubber', 80, out)
    for x, r, h in ((.08,.118,.0008),(.084,.128,.00065),(.0858,.141,.0007),
                    (.0854,.145,.00075),(.084,.149,.0006)):
        ring(hub+out*x, r, h, 'sidewall', out, 60)
    for i in range(46):
        a = i*TAU/46
        radial = X*sin(a) + Z*cos(a)
        u = radial.cross(out)
        p = hub+out*.0855+radial*.134
        cylinder(p-radial*.004-u*.002, p+radial*.004+u*.002, .00051, 'sidewall', 6)
    # Fit the staggered bars over the round shoulder. Height tapers at
    # the end of each sweep and the leading and trailing flanks differ.
    section = [(-.009,.171,.003,.55),(-.006,.171,.014,.94),
               (0,.172,.017,1),(.013,.171,.0173,1),(.036,.169,.017,.94),
               (.058,.165,.016,1),(.071,.161,.014,.97),(.078,.157,.014,.93),
               (.083,.153,.008,.85),(.085,.149,.002,.58)]
    shape = [(-.64,-.003),(-.5,.001),(-.45,.01),(-.4,.015),(-.312,.017),
             (.323,.017),(.413,.016),(.466,.013),(.54,.002),(.72,-.004)]
    count = 25 if front else 23
    pitch = TAU/count
    for i in range(count):
        for side in SIGNS:
            rows = []
            for x, r, h, width in section:
                row = []
                for f, height in shape:
                    a = pitch*(i+side*.242+f*.372*width) - x*(2.3+.78*(x/.085))
                    t = x+max(x-.04,0)*height*3.66
                    radial = X*sin(a) + Z*cos(a)
                    row.append(hub + out*(side*t) + radial*(r+height*h/.017))
                rows.append(row)
            skin(rows, 'lug')



def dish(c, out):
    # Separate the bored tyre from its load-bearing dish. The rolled lip
    # and barrel follow the hub when the user pulls it out of the tyre.
    spin(c,[(-.074,.104),(-.068,.106),(.07,.106),(.07,.101),
            (-.069,.101),(-.073,.093),(-.075,.102)], 'shell', 66, out)
    # Dish, rolled bright lip, eight chamfered fasteners and valve.
    spin(c, [(.009,.033),(.009,.062),(.012,.074),(.025,.087),
             (.028,.093),(.071,.096),(.071,.1),(.074,.106),(.073,.108),
             (.07,.108),(.065,.104),(.021,.099),(.013,.091),(.001,.07),
             (-.002,.04)], 'shell', 64, out)
    ring(c+out*.073, .1045, .0016, 'alloy', out, 60)
    spin(c, [(.002,.015),(.009,.05),(.017,.058),(.021,.056),
             (.022,.046),(.027,.045),(.033,.044),(.034,.03),(.024,.023),
             (.022,.016)], 'axle', 48, out)
    disc(c+out*.018, out, .018, .026, 'cast')
    disc(c+out*.033, out, .012, .015, 'satin')
    ring(c+out*.035, .03, .0013, 'steel', out, 36)
    for j in range(8):
        radial = X*cos(j*TAU/8)+Z*sin(j*TAU/8)
        p = c+radial*.05+out*.021
        bolt(p, out, .0047, 'alloy')
    radial = X*.6-Z*.8
    stem = c + out*.051 + radial*.096
    end = stem - radial*.016 + out*.009
    cylinder(stem,end,.0022,'seal',12)
    cylinder(end,end+out*.005-radial*.003,.0026,'stem',10)


def accessories(body):
    # Replace the scan's irregular tread and blurred hub with revolved
    # profiles at the measured centres. Keep the original part keys.
    for front, x in ((True,.2799), (False,-.3032)):
        for s in SIGNS:
            code = ('f' if front else 'r') + ('l' if s == 1 else 'r')
            c = Vector((x, s*.224, .189))
            part('wheel_'+code)
            tyre(c, Y*s, front)
            part('hub_'+code)
            dish(c, Y*s)
    # Both original reflectors sit in the curved front fascia. The lens
    # centres are inside the recess, not a label on an image of the vehicle.
    part('optics')
    for s in SIGNS:
        p = Vector((.505, .052*s, .417))
        axis = Vector((1, .241*s, -.011)).normalized()
        projector(p, axis, .0198, 'ice', n=40)
        ring(p+axis*.0017,.0196,.0011,'seal',axis,32)
    # A small raised model key follows the compound curve of each side.
    # It is part of the surface and remains readable under parallax.
    for s in SIGNS:
        def side(u, v, h):
            x, z = -.145-s*u, .45+v
            hit, point, _, _ = body.ray_cast((x,.5*s,z), (0,-s,0))
            if not hit:
                raise ValueError('Missing side panel for the T70 badge')
            return point+Y*s*(h+.00125)
        lettering('T70', side, .057, .0215, .0012, 'darkChrome')
    # Retain the three existing cover recesses on each side. Fit frames,
    # seals and visible fasteners to the original atlas rather than assigning
    # unverified connector types or connector pin numbers to them.
    part('case_trim')
    for s in SIGNS:
        for x, width, height in ((-.083,.058,.044),(.002,.038,.042),(.057,.036,.031)):
            wall = .254 if x>.04 else .249
            for up in SIGNS:
                box((x,s*wall,.289+up*height/2), (width,.004,.0036), 'seal', .0008, n=2)
                box((x,s*(wall+.0018),.289+up*height/2), (width,.002,.002), 'satin', .0006, n=2)
            for edge in SIGNS:
                box((x+edge*width/2,s*wall,.289), (.0038,.004,height+.003), 'seal', .0008, n=2)
                for up in SIGNS:
                    bolt((x+edge*width/2,s*(wall+.0019),.289+up*height/2),Y*s,.0017,'alloy',None)


def scan_surface(obj):
    # One bounded pass on the *connected* scan. UVs interpolate separately
    # on either side of their seams. Preserve hard edges and part boundaries.
    mesh = obj.data
    if mesh.has_custom_normals:
        bpy.context.view_layer.objects.active = obj
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.normal_update()
    crease = bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')
    for edge in bm.edges:
        angle = edge.calc_face_angle(0)
        edge[crease] = 1 if edge.is_boundary else max(0, min(1, (angle-.45)/.6))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new('Surface', 'SUBSURF')
    mod.levels = 1
    mod.uv_smooth = 'NONE'
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.set_sharp_from_angle(angle=.95)
    for face in obj.data.polygons:
        face.use_smooth = True
    obj.select_set(False)


def wheel_clearance(obj):
    """Keep the lower shell and the rear battery corners out of the tread.
    Retain the source UVs, axle centres and overall width of the exhibit.
    """
    if obj.name not in ('body_shell', 'battery_box'):
        return
    for v in obj.data.vertices:
        p = v.co
        side = abs(p.y)
        if side < .105:
            continue
        cx = .2799 if p.x > 0 else -.3032
        radius = ((p.x-cx)**2+(p.z-.189)**2)**.5
        if radius >= .211:
            continue
        if obj.name == 'body_shell':
            # Only the arc occupied by the tyre. The outer fender above
            # it and the stub inside the centre bore retain their shape.
            edge = min(1, max(0, (.211-radius)/.016), max(0, (radius-.064)/.028))
            if side > .131:
                p.y *= 1 - edge*(1-.131/side)
        elif p.x < 0 and radius < .193:
            p.x = cx + (.193**2 - (p.z-.189)**2)**.5
    if obj.name == 'battery_box':
        # Fit the two inset compartments between the original upper and
        # lower flanges. Retain the outer faces, UVs and split direction.
        for v in obj.data.vertices:
            p = v.co
            p.x = -.018+(p.x+.018)*.953
            p.y = (1 if p.y > 0 else -1) * (.254-(.254-abs(p.y))*.824)
            p.z = .289+(p.z-.289)*.872
    obj.data.update()


def build(args):
    if hashlib.sha256(SOURCE.read_bytes()).hexdigest() != 'c302a57addf389b9980871d4b4233816ba7b83a4de7b4029d9fb2ecc488d610d':
        raise ValueError('Recheck the T70 geometry against the new source.')
    parts = json.loads((ROOT/'public/models/t70-parts/parts.json').read_text())['parts']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(SOURCE))
    bpy.ops.object.select_all(action='DESELECT')
    for obj in list(scene.objects):
        if obj.name.startswith(('wheel_', 'hub_')):
            bpy.data.objects.remove(obj, do_unlink=True)
            continue
        print("Retaining UVs", obj.name, flush=True)
        scan_surface(obj)
        wheel_clearance(obj)
        # Pack the original atlas separately in pack-precision.mjs so no
        # image is encoded twice. Retain every loop UV on the new surface.
        key = obj.name
        slot = bpy.data.materials.new('scan_' + key)
        slot.use_nodes = True
        obj.data.materials[0] = slot
        assert obj.data.uv_layers.active
        obj.data.name = key
    geometry.FINE = True
    INDEX.clear()
    palette(MATERIALS, 'cca854', 'e9e7df', '326164')
    bpy.context.view_layer.update()
    accessories(scene.objects['body_shell'])
    create_meshes()
    for target, additions in [('body_shell','optics'), ('battery_box','case_trim')]:
        obj = scene.objects[target]
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        scene.objects[additions].select_set(True)
        bpy.ops.object.join()
        bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.update()
    objs = list(scene.objects)
    assert len(objs) == len(parts) == 14
    # Ground each tyre using the contact point, not its bounding radius.
    for obj in objs:
        obj.data.name = 'inspection_' + obj.name
        if obj.name.startswith('wheel_'):
            obj.data.transform(Matrix.Translation(-Z*min(v.co.z for v in obj.data.vertices)))
            obj.data.update()
    bpy.context.view_layer.update()
    lo, hi = bounds(objs)
    print('ENVELOPE', list(lo), list(hi), flush=True)
    count = 0
    for obj in objs:
        assert obj.matrix_world == Matrix.Identity(4), obj.name
        obj.data.calc_loop_triangles()
        count += len(obj.data.loop_triangles)
    print('MESH T70 triangles', count, 'objects', len(objs), flush=True)
    if args.rays:
        bake_visibility(objs, hi-lo, args.rays)
    for entry in parts:
        obj = scene.objects[entry['name']]
        obj['part_id'] = entry['part_id']
        obj['source_part'] = entry['source_part']
        obj['label_zh'] = entry['label_zh']
        obj['explode_dir'] = entry['explode_dir']
        obj['surface_visibility'] = bool(args.rays)
        # Preserve part-local pivots. The workshop uses them to approach
        # the selected wheel from outside the machine.
        low, high = bounds([obj])
        c = (low+high)*.5
        obj.data.transform(Matrix.Translation(-c))
        obj.location = c
        obj.data.update()
    bpy.context.view_layer.update()
    args.out.mkdir(exist_ok=True, parents=True)
    bpy.ops.export_scene.gltf(filepath=str(args.out/'t70.glb'), export_format='GLB',
        export_extras=True, export_yup=True, export_animations=False, export_vertex_color='ACTIVE',
        export_texcoords=True, export_tangents=False, export_normals=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--rays', type=int, default=64)
    build(parser.parse_args(sys.argv[sys.argv.index('--')+1:]))
