"""Open the portable exhibits in Blender. Check exported faces, assembly
motion and selected interference pairs. Illustrative display poses only.
Run with --background --factory-startup --disable-autoexec --python-exit-code 1.
"""
import json
import sys
from math import radians
from pathlib import Path

import bpy
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = json.loads((ROOT/'shared/inspection-models.json').read_text())


def geometry(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    return ([v.co.copy() for v in mesh.vertices], [tuple(t.vertices) for t in mesh.loop_triangles])


def check(path, model):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=str(path))
    scene.frame_set(0)
    objects = {o.name: o for o in scene.objects if o.type == 'MESH'}
    meta = MANIFEST[model]
    assemblies = meta['assemblies']
    assert set(assemblies).issubset(objects)
    data = {name: geometry(obj) for name, obj in objects.items()}
    count = sum(len(faces) for _, faces in data.values())
    assert count == meta['triangles'], (path, count, meta['triangles'])
    start = {k: o.matrix_world.copy() for k, o in objects.items()}

    def tree(key):
        vertices, faces = data[key]
        m = objects[key].matrix_world
        return BVHTree.FromPolygons([m@v for v in vertices], faces, all_triangles=True)

    def clear(name, moving, stationary):
        for key, fixed in stationary.items():
            hits = moving.overlap(fixed)
            if hits:
                raise ValueError(f'{path.name} frame {scene.frame_current} {name} touches {key}: {len(hits)}')

    if model == '6m':
        internals = {name: tree(name) for name in objects if name != 'hood'}
        clear('engine', internals['engine'], {k: internals[k] for k in
              ('radiator', 'frame', 'front', 'cab', 'interior', 'exhaust', 'frontHitch')})
        clear('radiator', internals['radiator'], {k: internals[k] for k in ('frame', 'front', 'frontHitch')})
        # Sample every key of the lifting motion, including both endpoints.
        # The return retraces those transforms. Split poses are illustrative.
        for frame in range(9, 57):
            scene.frame_set(frame)
            clear('hood', tree('hood'), internals)
        angle = start['hood'].to_quaternion().rotation_difference(objects['hood'].matrix_world.to_quaternion()).angle
        assert abs(angle - radians(61.38)) < .0001, angle
        print('48 lift poses clear', flush=True)
        del internals
    else:
        textures = [img for img in bpy.data.images if img.type == 'IMAGE' and img.size[0]]
        assert len(textures) >= 3 and all(tuple(img.size) == (2048, 2048) for img in textures)
        # Roof sensors seat in openings along the original scan seams. Check
        # the refitted wheel/tyre/hub and battery bay, not those fixed joints.
        body = {'body_shell': tree('body_shell')}
        clear('battery_box', tree('battery_box'), body)
        body['battery_box'] = tree('battery_box')
        for key in ('fl', 'fr', 'rl', 'rr'):
            hub = 'hub_'+key
            rim = tree(hub)
            clear(hub, rim, body)
            clear('wheel_'+key, tree('wheel_'+key), {**body, hub: rim})
        del body
        for frame in (24, 30, 36, 42, 48, 54, 69):
            scene.frame_set(frame)
            for key in ('fl', 'fr', 'rl', 'rr'):
                clear('wheel_'+key, tree('wheel_'+key), {'hub_'+key: tree('hub_'+key)})
        print('Four wheels, hubs and side enclosures clear', flush=True)

    scene.frame_set(240 if model == '6m' else 90)
    for name in assemblies:
        move = (objects[name].matrix_world.translation-start[name].translation).length
        assert move > .01, (name, move)
    scene.frame_set(330 if model == '6m' else 180)
    for name, obj in objects.items():
        delta = obj.matrix_world - start[name]
        assert all(abs(x) < .00001 for row in delta for x in row), name
    print(path.name, count, 'triangles', len(assemblies), 'moving assemblies. Assembled pose restored.', flush=True)


if __name__ == '__main__':
    root = Path(sys.argv[-1]).resolve()
    check(root/'6M-2104.glb', '6m')
    check(root/'T70.glb', 't70')
