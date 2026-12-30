"""Fit the viewport and material lighting for an editable cutaway scene."""
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from hall_studio import finish_for_camera

# Directions in the browser's Y-up coordinate system.
ANGLES = {
    'engine': (.49, .265, 1),
    'filter': (.72, .48, 1),
    'hub': (.75, .45, 1),
    'wheel': (.75, .45, 1),
    'console': (.23, .389, 1),
    'motor': (.68, .49, 1),
    'battery': (.52, .87, 1),
    'navigation': (.61, .67, 1),
    'board': (.32, .49, 1),
    'distribution': (.17, .182, 1),
    'cylinder': (.384, .411, 1),
}


def rig(scene, name, objects):
    direction = ANGLES.get(name, (.55, .39, 1))
    v = Vector((direction[0], -direction[2], direction[1])).normalized()
    rotation = (-v).to_track_quat('-Z', 'Y')
    data = bpy.data.cameras.new('Section')
    camera = scene.camera = bpy.data.objects.new('Section', data)
    scene.collection.objects.link(camera)
    camera.rotation_euler = rotation.to_euler()
    center, scale = fit_camera(scene, objects)
    world_lights(scene, center, scale)


def fit_camera(scene, objects, padding=.88):
    camera = scene.camera
    data = camera.data
    rotation = camera.rotation_euler.to_quaternion()
    inverse = rotation.inverted()
    points = [inverse @ (obj.matrix_world @ vertex.co) for obj in objects for vertex in obj.data.vertices]
    lower = Vector([min(p[i] for p in points) for i in range(3)])
    upper = Vector([max(p[i] for p in points) for i in range(3)])
    ext = upper - lower
    scale = max(ext.x, ext.y, ext.z) / 5
    data.lens = 78
    data.sensor_width = 36
    data.clip_start = .015 * scale
    data.clip_end = 200 * scale
    slope_x = 18 / data.lens * padding
    slope_y = slope_x * scene.render.resolution_y / scene.render.resolution_x
    x0, x1 = [max(p.z + k * p.x / slope_x for p in points) for k in (-1, 1)]
    y0, y1 = [max(p.z + k * p.y / slope_y for p in points) for k in (-1, 1)]
    distance = .5 * max(x0 + x1, y0 + y1)
    camera.location = rotation @ Vector(((x1 - x0) * slope_x * .5, (y1 - y0) * slope_y * .5, distance))
    return rotation @ ((lower + upper) * .5), scale


def world_lights(scene, center, scale):
    world = scene.world = bpy.data.worlds.new('Cool ambient')
    world.use_nodes = True
    background = world.node_tree.nodes.get('Background')
    background.inputs['Color'].default_value = (.72, .82, .97, 1.)
    background.inputs['Strength'].default_value = .323

    def card(label, pos, power, w, h, tint=(1., 1., 1.)):
        light = bpy.data.lights.new(label, type='AREA')
        light.shape = 'RECTANGLE'
        light.size = w * scale
        light.size_y = h * scale
        light.energy = power * scale ** 2
        light.color = tint
        item = bpy.data.objects.new(label, light)
        scene.collection.objects.link(item)
        item.location = center + Vector(pos) * scale
        item.rotation_euler = (center - item.location).to_track_quat('-Z', 'Y').to_euler()

    card('Softbox', (-3.5, -4.6, 6.9), 1140, 4.7, 3.15, (1., .925, .83))
    card('Window', (4.8, -2.7, 3.3), 635, 3.9, 1.34, (.71, .84, 1.))
    card('Ceiling', (.25, .42, 6.5), 624, 4.25, .93)
    card('Strip', (-1.82, 5.15, 3.73), 1560, 5., .88, (.81, .89, 1.))
    card('Lower bounce', (1.56, -3.62, -4.7), 354, 4.9, 2.37, (.91, .965, 1.))
    card('Warm edge', (4.24, 3.8, .76), 411, .54, 4.33, (1., .78, .54))
    card('Left edge', (-4.76, -.12, .14), 223, .52, 3.96, (.86, .956, 1.))


def section_scene(glb):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb))
    bpy.context.view_layer.update()
    scene = bpy.context.scene
    scene.name = glb.stem
    scene.unit_settings.system = 'NONE'
    scene['purpose'] = '结构原理示意。不得据图确定线路、零件规格、装配顺序或维修工艺。'
    meshes = [o for o in scene.objects if o.type == 'MESH']
    assert meshes
    for mat in bpy.data.materials:
        name = mat.name.split('.')[0]
        shader = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        if name in ('paint', 'green', 'enamel', 'cap', 'charcoal', 'pcb'):
            shader.inputs['Coat Weight'].default_value = .31
            shader.inputs['Coat Roughness'].default_value = .184
        if name in ('rubber', 'glass', 'seal', 'iron', 'alloy'):
            shader.name = 'Principled BSDF'
            finish_for_camera({'cast' if name == 'iron' else name: mat})
    scene.render.engine = 'CYCLES'
    scene.cycles.use_denoising = False
    scene.cycles.samples = 72
    scene.cycles.adaptive_min_samples = 7
    scene.cycles.adaptive_threshold = .021
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 3
    scene.cycles.sample_clamp_indirect = 2.6
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.render.film_transparent = True
    scene.render.resolution_x = 1620
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = -.78
    rig(scene, glb.stem.split('-')[0], meshes)
    return scene
