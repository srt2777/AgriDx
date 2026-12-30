"""Render the supplied Honghu, without changing the source or the web model."""
import argparse
import hashlib
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True
from build_hall import ROOT, bounds
from hall_studio import studio


def finish(obj):
    # The imported glTF shares one material across the tyre, hub and shell.
    # Keep the scan and its normal map. Match studio-rendering.ts in the viewer.
    m = obj.data.materials[0].copy()
    obj.data.materials[0] = m
    m.name = obj.name
    nodes = m.node_tree.nodes
    link = m.node_tree.links.new
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    tyre = obj.name.startswith('wheel_')
    shell = obj.name in ('body_shell', 'roof_cap')
    if tyre:
        base = bsdf.inputs['Base Color']
        colour = base.links[0].from_socket
        mix = nodes.new('ShaderNodeVectorMath')
        mix.operation = 'SCALE'
        mix.inputs['Scale'].default_value = .225
        link(colour, mix.inputs[0])
        link(mix.outputs[0], base)
    for field, value in [('Metallic', 0 if tyre else None),
                         ('Roughness', .87 if tyre else .34 if shell else .46),
                         ('Specular IOR Level', .18 if tyre else .42),
                         ('Coat Weight', .35 if shell else 0),
                         ('Coat Roughness', .24)]:
        if value is not None:
            socket = bsdf.inputs[field]
            for old in list(socket.links):
                m.node_tree.links.remove(old)
            socket.default_value = value
    for node in nodes:
        if shell and node.type == 'NORMAL_MAP':
            node.inputs['Strength'].default_value *= .55


def build(args):
    source = ROOT / 'tools/model-sources/t70_parts.glb'
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    if digest != 'c302a57addf389b9980871d4b4233816ba7b83a4de7b4029d9fb2ecc488d610d':
        raise ValueError('Confirm the new model and its axes before rendering.')
    parts = json.loads((ROOT / 'public/models/t70-parts/parts.json').read_text())['parts']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    scene = bpy.context.scene
    meshes = [o for o in scene.objects if o.type == 'MESH']
    assert sorted(o.name for o in meshes) == sorted(p['name'] for p in parts)
    for part in parts:
        o = scene.objects[part['name']]
        finish(o)
        if args.split:
            o.location += Vector(part['explode_dir_blender_zup'])
    bpy.context.view_layer.update()
    lo, hi = bounds(meshes)
    origin = Vector(((lo.x+hi.x)/2, (lo.y+hi.y)/2, lo.z))
    for o in meshes:
        o.location -= origin
    bpy.context.view_layer.update()
    name = 't70-expanded.png' if args.split else 't70.png'
    studio(scene, hi-lo, args.out/name, {}, args.samples, args.width)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--split', action='store_true')
    parser.add_argument('--samples', type=int, default=192)
    parser.add_argument('--width', type=int, default=1280)
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    args.out.mkdir(parents=True, exist_ok=True)
    build(args)
