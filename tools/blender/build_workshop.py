"""Build the original Sijia teaching tractor in Blender.
The 23 catalogue IDs and 26 selectable components remain the public API.
The in-browser animated power unit fits inside the engine mesh. See HALL.md.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True
from build_hall import MATERIALS, ROOT, bounds, create_meshes, fit
from hall_geometry import (ASSEMBLY_MAP, INDEX, X, Y, Z, TAU, SIGNS, bolt, box, cos,
                           cylinder, disc, part, ring, rot, sin, spin, tubing)
from hall_power import power_unit
from hall_vehicle import deck, exhaust, running_gear, weights
from hall_bonnet import hood
from hall_cabin import cab
from hall_linkage import rear_linkage
from hall_studio import bake_visibility, palette, studio


def drivetrain():
    power_unit()
    part('battery')
    box((0,-1.954,.909),(.557,.311,.269),'black',.024)
    box((0,-1.954,1.032),(.564,.323,.047),'vinyl',.012)
    for s in SIGNS:
        x = s*.214
        disc((x,-1.94,1.072),Z,.055,.027,'steel',16)
        box((x,-1.94,1.091),(.106,.086,.049),'red' if s > 0 else 'black',.013)
        tubing([(x,-1.94,1.091),(x*1.47,-1.903,1.081),(x*1.45,-1.756,.974)],
               .011,'rubber')
        box((s*.132,-1.954,.916),(.026,.331,.286),'steel',.008)
    # Dry clutch cover and flange with the input shaft on the crank axis.
    part('clutch')
    center = Vector((0,-.36,1.014))
    spin(center,[(-.164,.086),(-.164,.313),(-.139,.339),(-.083,.339),
                 (.116,.238),(.141,.214),(.141,.086)],'cast',40,Y)
    disc(center,Y,.392,.081,'satin',24)
    for i in range(12):
        a=TAU*i/12
        bolt(center+X*(.299*cos(a))+Z*(.299*sin(a))-Y*.166,-Y,.016)
    part('gearbox')
    box((0,.378,.875),(.559,1.124,.504),'cast',.071)
    for j in range(6):
        box((0,-.126+j*.201,.879),(.591,.034,.543),'axle',.015)
    for s in SIGNS:
        for j in range(5):
            bolt((s*.298,-.094+j*.231,1.043),s*X,.016)
        box((s*.291,.394,.856),(.031,.685,.281),'satin',.014)
        for h in (.759,.955):
            for j in range(4):
                bolt((s*.312,.102+j*.193,h),s*X,.014)
    for y in (-.184,.946):
        disc((0,y,.918),Y,.155,.167,'cast',26)
        disc((0,y,.918),Y,.247,.078,'steel',20)


def machine(font):
    ASSEMBLY_MAP.update(front='front_axle', rear='rear_axle', hood='engine_hood',
                        interior='cab', hitch='three_point_hitch')
    deck('a3', 1.42, workshop=True)
    weights(1.42, 5.59, 'a3')
    running_gear(-1.42,1.42,.72,.943,1.918,2.,.722,'a3')
    hood('a3', workshop_font=font)
    exhaust('a3')
    cab(.736,1.207,1.829,1.59,1.842,'paint','a3')
    rear_linkage(1.42,'a3')
    drivetrain()


def build(args):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    INDEX.clear()
    MATERIALS.clear()
    palette(MATERIALS, '19794b', 'f5bf3e', 'edbf4f')
    machine(bpy.data.fonts.load(str(args.cjk)))
    objects = create_meshes()
    for obj in objects:
        if obj.name.startswith('wheel_'):
            obj.data.transform(Matrix.Translation(-Z * min(v.co.z for v in obj.data.vertices)))
            obj.data.update()
    extent = fit(objects, (0, 0, 0))
    spec = json.loads((ROOT/'public/models/tractor-parts/parts.json').read_text())
    leaves = {leaf['name']: leaf for p in spec['parts'] for leaf in p.get('children', [p])}
    assert set(leaves) == {o.name for o in objects}, set(leaves).symmetric_difference(INDEX)
    lookup = {o.name:o for o in objects}
    for obj in objects:
        obj.data.calc_loop_triangles()
    if not args.poster_only:
        # The bake expects world-space vertex positions, before local pivots.
        bake_visibility(objects, extent, args.rays)
        for obj in objects:
            # +X forward, -Z to the driver's left in the workshop glTF.
            obj.data.transform(Matrix.Rotation(math.pi/2,4,'Z'))
            obj.data.update()
        bpy.context.view_layer.update()
        for obj in objects:
            leaf = leaves[obj.name]
            pivot = sum((Vector(c) for c in obj.bound_box), Vector())/8
            obj.data.transform(Matrix.Translation(-pivot))
            obj.location = pivot
            obj.data.update()
            obj['part_id'] = leaf['part_id']
            obj['label_zh'] = leaf['label_zh']
            obj['explode_dir'] = leaf['explode_dir']
            obj['explode_dir_blender'] = leaf['explode_dir_blender_zup']
            obj['surface_visibility'] = True
        for p in spec['parts']:
            if p.get('is_group'):
                group = bpy.data.objects.new(p['name'],None)
                bpy.context.collection.objects.link(group)
                group['part_id'] = p['part_id']
                group['label_zh'] = p['label_zh']
                for leaf in p['children']:
                    lookup[leaf['name']].parent = group
        bpy.context.view_layer.update()
        bpy.ops.export_scene.gltf(filepath=str(args.out/'tractor_parts.glb'), export_format='GLB',
                                  export_extras=True, export_yup=True, export_animations=False,
                                  export_vertex_color='ACTIVE', export_texcoords=False,
                                  export_tangents=False, export_normals=True)
    if args.poster_only:
        if args.split:
            for name,leaf in leaves.items():
                x,y,z = leaf['explode_dir']
                lookup[name].location = (-z,-x,y)
            bpy.context.view_layer.update()
            lo, hi = bounds(objects)
            extent = hi - lo
            for obj in objects:
                obj.location.z -= lo.z
            bpy.context.view_layer.update()
        name = 'diesel-expanded.png' if args.split else 'diesel.png'
        studio(scene, extent, args.out/name, MATERIALS, args.samples, args.width)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, default=ROOT/'tmp/workshop')
    parser.add_argument('--cjk', type=Path, default=Path('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'))
    parser.add_argument('--rays', type=int, default=56)
    parser.add_argument('--poster-only', action='store_true')
    parser.add_argument('--split', action='store_true')
    parser.add_argument('--samples', type=int, default=128)
    parser.add_argument('--width', type=int, default=1080)
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    args.out = args.out.resolve()
    args.out.mkdir(parents=True, exist_ok=True)
    build(args)
