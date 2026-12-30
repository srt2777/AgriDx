"""Package a pair of exported glTF poses as an editable, script-free exploded view.

The web exporter provides both endpoints, including shifts within one part
(e.g. the pins of a connector). We use the same pose at both endpoints. All
links and the camera use the same easing to stay inside the viewing frustum.
"""
import argparse
import json
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from section_scene import fit_camera, section_scene

START, END = 1, 73


def locations(path):
    with path.open('rb') as fp:
        magic, version, size, length, kind = struct.unpack('<4sIII4s', fp.read(20))
        if magic != b'glTF' or version != 2 or size != path.stat().st_size or kind != b'JSON':
            raise ValueError(path)
        doc = json.loads(fp.read(length))
    if len(doc['buffers']) != 1 or 'uri' in doc['buffers'][0] or doc.get('images'):
        raise ValueError(f'Unexpected external data in {path}')
    # glTF Y up -> Blender Z up. The exporter emits translations in a matrix.
    result = {}
    for node in doc['nodes']:
        if 'mesh' in node:
            continue
        xyz = node['matrix'][12:15] if 'matrix' in node else node.get('translation', (0, 0, 0))
        name = node['name']
        if name in result:
            raise ValueError(f'Duplicate link {name} in {path}')
        result[name] = Vector((xyz[0], -xyz[2], xyz[1]))
    return result


def check(scene):
    meshes = [o for o in scene.objects if o.type == 'MESH']
    if bpy.data.libraries or bpy.data.images or any(t.use_module for t in bpy.data.texts):
        raise ValueError('External asset or executable text in drawing')
    if not meshes or not all(o.get('piece') and o.data.materials for o in meshes):
        raise ValueError('Missing mesh assignments')
    if {o['piece'] for o in meshes} != {o['role'] for o in scene.objects if o.get('role')}:
        raise ValueError('Mismatched parts')
    return meshes


def compose(key, models, target):
    closed = locations(models / (key + '-cut.glb'))
    spread = locations(models / (key + '-split-cut.glb'))
    if closed.keys() != spread.keys():
        raise ValueError(f'Mismatched links in {key}')
    scene = section_scene(models / (key + '-cut.glb'))
    meshes = check(scene)
    links = [(scene.objects[n], p, spread[n]) for n, p in closed.items()]
    for item, begin, finish in links:
        if (item.location - begin).length > 1e-5:
            raise ValueError(f'Unexpected initial position in {key} / {item.name}')
        if (begin - finish).length > 1e-6:
            item.keyframe_insert('location', frame=START)
            item.location = finish
            item.keyframe_insert('location', frame=END)
    bpy.context.view_layer.update()
    camera = scene.camera
    camera.keyframe_insert('location', frame=START)
    fit_camera(scene, meshes, .86)
    camera.keyframe_insert('location', frame=END)
    for item, _, _ in links:
        if item.get('role'):
            item.name = item['label'] + '  /  ' + item['role']
    scene.frame_start, scene.frame_end = START, END
    scene.render.fps = 24
    scene.render.filepath = '//' + key + '-'
    scene.timeline_markers.new('组合  /  Assembled', frame=START)
    scene.timeline_markers.new('展开  /  Exploded', frame=END)
    scene.frame_set(START)
    scene['说明'] = '拖动时间轴查看部件关系。展开顺序不代表拆装步骤。'
    scene['view'] = 'Cutaway illustration. Motion is not a service sequence.'
    bpy.context.view_layer.update()
    for scr in bpy.data.screens:
        for area in scr.areas:
            if area.type != 'VIEW_3D':
                continue
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.show_gizmo = False
            space.camera = camera
            space.region_3d.view_perspective = 'CAMERA'
            space.region_3d.view_camera_zoom = 4.
            space.shading.type = 'SOLID'
            space.shading.color_type = 'MATERIAL'
            space.shading.show_cavity = True
            space.shading.cavity_type = 'WORLD'
    bpy.context.preferences.filepaths.save_version = 0
    dest = target / (key + '.blend')
    bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True, check_existing=False)
    # Reopen each saved file in isolation and verify the two key poses.
    names = {o.name: (begin, finish) for o, begin, finish in links}
    bpy.ops.wm.open_mainfile(filepath=str(dest), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    check(scene)
    for ix, frame in enumerate([START, END]):
        scene.frame_set(frame)
        for name, endpoint in names.items():
            if (scene.objects[name].location - endpoint[ix]).length > 1e-5:
                raise ValueError(f'Unexpected location at {frame} in {key} / {name}')
    print('Verified', key, len(links), 'links', len(meshes), 'meshes', flush=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('glbs', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('--part')
    args = p.parse_args(sys.argv[sys.argv.index('--') + 1:])
    if args.glbs.resolve() == args.output.resolve():
        p.error('Use a separate output directory')
    args.output.mkdir(exist_ok=True, parents=True)
    keys = [args.part] if args.part else [path.stem.removesuffix('-cut')
        for path in sorted(args.glbs.glob('*-cut.glb')) if not path.stem.endswith('-split-cut')]
    if not keys or not all(k.isidentifier() for k in keys):
        p.error('No cutaways found or invalid section name')
    for key in keys:
        compose(key, args.glbs.resolve(), args.output.resolve())
