"""Materials and the photographic light rig for the local Blender gallery.

The portable finish is exported to glTF. The final Cycles pass also evaluates
micro relief, coated glass and the sweep of the studio. All scales are metres.
"""
import math

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# sRGB base, metallic, roughness, clear coat. Black parts retain an albedo:
# dark gaps should come from occlusion, not from crushing the material.
FINISHES = {
    'paint': (None, .18, .224, .43),
    'rim': (None, .27, .275, .28),
    'trim': (None, .17, .244, .29),
    'shell': ('e8ebe7', .12, .275, .31),
    'rubber': ('242526', 0, .74, 0),
    'lug': ('27282a', 0, .695, 0),
    'steel': ('999fa2', .88, .32, 0),
    'light': ('dce0df', .97, .143, 0),
    'axle': ('3d4042', .55, .46, .065),
    'black': ('1c2022', .18, .365, .07),
    'amber': ('fb8012', .15, .167, .48),
    'lamp': ('e6f1fb', .62, .14, .46),
    'red': ('c60e0a', .29, .168, .58),
    'glass': ('65828a', .24, .103, 0),
    'screen': ('0f2433', .29, .18, .27),
    'track': ('91f0c1', .15, .28, .21),
    'field': ('48935e', .02, .49, .08),
    'cast': ('303639', .65, .53, 0),
    'satin': ('575c62', .83, .29, 0),
    'alloy': ('ccd0d3', .84, .226, 0),
    'shadow': ('0e1011', .03, .82, 0),
    'fabric': ('605b50', 0, .9, 0),
    'leather': ('b19d81', .01, .66, 0),
    'vinyl': ('474848', .07, .59, 0),
    'seal': ('131617', 0, .56, 0),
    'mesh': ('292d2e', .57, .435, 0),
    'darkChrome': ('464951', .9, .186, .19),
    'mirror': ('bfced6', .98, .053, 0),
    'lens': ('cadce2', .32, .067, 0),
    'ice': ('ccdefa', .44, .205, .38),
    'ochre': ('f0ad25', .26, .32, .16),
    'blue': ('1761b6', .16, .34, .18),
    'decal': ('f3f4ee', .03, .357, .18),
    'stem': ('937041', .75, .31, .05),
    'sidewall': ('292a2a', .02, .643, 0),
}


def palette(materials, body, rim, trim):
    colors = dict(paint=body, rim=rim, trim=trim)
    for name, (default, metal, rough, coat) in FINISHES.items():
        color = colors.get(name, default)
        linear = [((int(color[i:i+2], 16) / 255 + .055) / 1.055) ** 2.4 for i in (0, 2, 4)]
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        shader = m.node_tree.nodes.get('Principled BSDF')
        for key, value in [('Base Color', (*linear, 1)), ('Metallic', metal), ('Roughness', rough),
                           ('Coat Weight', coat), ('Coat Roughness', .132 if name == 'paint' else .178)]:
            shader.inputs[key].default_value = value
        alpha = {'glass': .186, 'lens': .235}.get(name, 1.)
        if alpha < 1:
            shader.inputs['Alpha'].default_value = alpha
            m.surface_render_method = 'BLENDED'
        m.diffuse_color = (*linear, alpha)
        m.use_backface_culling = True
        materials[name] = m


def bake_visibility(objects, extent, rays):
    """Bake a local, diffuse visibility term for the *interactive* model.

    Use one fixed distribution for all vertices so that neighbouring surfaces
    sample the same directions and adjacent facets do not sparkle. Exclude
    glazing and soften distant contacts: shadows under the bonnet must not
    turn the engine black when an assembly is isolated. The Cycles pass does
    its own ray tracing and never reads these colours.
    """
    points, faces = [], []
    for obj in objects:
        mesh = obj.data
        opaque = {i for i, m in enumerate(mesh.materials) if m.name not in ('glass', 'lens')}
        start = len(points)
        points.extend(v.co.copy() for v in mesh.vertices)
        faces.extend(tuple(start + i for i in tri.vertices) for tri in mesh.loop_triangles
                     if tri.material_index in opaque)
    cast = BVHTree.FromPolygons(points, faces, all_triangles=True).ray_cast
    reach = min(.89, max(extent) * .163)
    offset = reach * .00115
    directions = []
    for i in range(rays * 2):
        z = (i+.5)/rays-1
        alpha = i*math.pi*(3-math.sqrt(5))
        r = math.sqrt(1-z*z)
        directions.append(Vector((r*math.cos(alpha), r*math.sin(alpha), z)))
    for obj in objects:
        mesh = obj.data
        colors = mesh.color_attributes.new(name="Visibility", type='BYTE_COLOR', domain='POINT')
        mesh.color_attributes.active_color_index = 0
        for v in mesh.vertices:
            normal = v.normal
            origin = v.co + normal*offset
            weight = total = 0.
            for direction in directions:
                cosine = direction.dot(normal)
                if cosine <= .018:
                    continue
                weight += cosine
                d = cast(origin, direction, reach)[3]
                if d is not None:
                    total += cosine*(1-d/reach)**2
            visible = 1 - total/max(weight, .001)
            shade = .235 + .765*visible**1.4
            colors.data[v.index].color = (shade, shade, shade, 1.)
        mesh.update()


def finish_for_camera(materials):
    """Submillimetre rubber grain, cast-metal texture and laminated glass."""
    for name, mat in materials.items():
        if not mat.users:
            continue
        tree = mat.node_tree
        create, link = tree.nodes.new, tree.links.new
        p = tree.nodes.get('Principled BSDF')
        if name in ('glass', 'lens'):
            outer = name == 'glass'
            # A window has an inner and an outer face. The transmissive ray
            # stays straight as it would after leaving a thin parallel slab.
            p.inputs['Alpha'].default_value = 1
            p.inputs['Base Color'].default_value = (.90, .97, 1., 1.)
            p.inputs['Metallic'].default_value = 1.
            p.inputs['Roughness'].default_value = .054 if outer else .072
            t = create('ShaderNodeBsdfTransparent')
            t.inputs[0].default_value = (.905, .956, .962, 1) if outer else (.94, .97, 1., 1.)
            # Both faces use the outside Fresnel term. A straight-through
            # ray has not bent toward the normal in this thin-sheet model.
            geom = create('ShaderNodeNewGeometry')
            index = create('ShaderNodeMath')
            index.operation = 'MULTIPLY_ADD'
            index.inputs[1].default_value = 1/1.46-1.46
            index.inputs[2].default_value = 1.46
            link(geom.outputs['Backfacing'], index.inputs[0])
            fresnel = create('ShaderNodeFresnel')
            link(index.outputs[0], fresnel.inputs[0])
            mix = create('ShaderNodeMixShader')
            link(fresnel.outputs[0], mix.inputs[0])
            link(t.outputs[0], mix.inputs[1])
            link(p.outputs[0], mix.inputs[2])
            link(mix.outputs[0], tree.nodes.get('Material Output').inputs[0])
            continue
        if name == 'mesh':
            # Staggered punched-steel pores beneath the true grille blades.
            coords = create('ShaderNodeTexCoord')
            pattern = create('ShaderNodeTexVoronoi')
            pattern.inputs['Scale'].default_value = 115
            pattern.inputs['Randomness'].default_value = 0
            link(coords.outputs['Object'], pattern.inputs['Vector'])
            holes = create('ShaderNodeValToRGB')
            inside, outside = holes.color_ramp.elements
            inside.position = .38
            inside.color = (.002, .0023, .0028, 1)
            outside.position = .46
            outside.color = (.052, .058, .061, 1)
            link(pattern.outputs['Distance'], holes.inputs[0])
            link(holes.outputs['Color'], p.inputs['Base Color'])
            bump = create('ShaderNodeBump')
            bump.inputs['Strength'].default_value = .39
            bump.inputs['Distance'].default_value = .00064
            link(holes.outputs['Color'], bump.inputs['Height'])
            link(bump.outputs[0], p.inputs['Normal'])
            continue
        grain = {
            'rubber': (540, .00038, .55), 'sidewall': (680, .00027, .5),
            'lug': (430, .00057, .56), 'cast': (780, .00032, .48),
            'axle': (420, .00035, .39), 'fabric': (580, .00045, .52),
            'leather': (680, .00034, .35), 'vinyl': (490, .00031, .32),
            'steel': (800, .00014, .24), 'seal': (310, .00012, .17),
            'paint': (386, .000045, .13), 'rim': (415, .000069, .16),
        }.get(name)
        if not grain:
            continue
        scale, depth, amount = grain
        coords = create('ShaderNodeTexCoord')
        noise = create('ShaderNodeTexNoise')
        link(coords.outputs['Object'], noise.inputs['Vector'])
        noise.inputs['Scale'].default_value = scale
        noise.inputs['Detail'].default_value = 2.3
        noise.inputs['Roughness'].default_value = .67
        bump = create('ShaderNodeBump')
        link(noise.outputs[0], bump.inputs['Height'])
        bump.inputs['Strength'].default_value = amount
        bump.inputs['Distance'].default_value = depth
        link(bump.outputs[0], p.inputs['Normal'])


def camera(scene, extent, ratio, key):
    size = max(extent)
    # Long lens at approximately grille height. Look down on the deck
    # of the wide implements so the separation of rows stays visible.
    direction, lens = {
        'b1': ((1.05, -1.3, .69), 57),
        'b3': ((.697, 1.29, .70), 58),
        'c2': ((.89, -1.28, .445), 59),
        'd1': ((.406, -1.31, 1.352), 62),
        'd2': ((.61, -1.59, .52), 65),
        'd3': ((1.1, -1.23, .49), 60),
        't70': ((.91, -1.21, .47), 64),
        't70-expanded': ((1., -.231, .354), 64),
        'diesel': ((-1.1, -1.19, .385), 61),
        'diesel-expanded': ((-1.24, -.83, .82), 62),
    }.get(key, ((1.16, -1.34, .281), 59))
    pivot = Vector((0, 0, extent.z*.49))
    ray = Vector(direction).normalized()
    orient = (-ray).to_track_quat('-Z', 'Y')
    inv = orient.inverted()
    tx = 18. / lens * .871
    ty = tx * ratio
    # Solve the four perspective support planes on the actual mesh, then
    # centre the projected bounds without an approximate bounding sphere.
    verts = [inv @ (obj.matrix_world @ v.co - pivot)
             for obj in scene.objects if obj.type == 'MESH' for v in obj.data.vertices]
    left, right = [max(p.z + sign * p.x / tx for p in verts) for sign in (-1, 1)]
    bottom, top = [max(p.z + sign * p.y / ty for p in verts) for sign in (-1, 1)]
    aim = pivot + orient @ Vector(((right-left)*tx*.5, (top-bottom)*ty*.5, 0))
    distance = max(left+right, bottom+top) * .5
    # Reserve extra space under the contact patch for the sweep.
    aim -= orient @ Vector((0, distance*ty*.036, 0))
    bpy.ops.object.camera_add(location=aim + ray * distance)
    cam = bpy.context.object
    cam.rotation_euler = orient.to_euler()
    cam.data.lens = lens
    cam.data.sensor_width = 36
    cam.data.sensor_fit = 'HORIZONTAL'
    cam.data.clip_start = .001
    cam.data.clip_end = max(100, size * 12)
    scene.camera = cam


def studio(scene, extent, path, materials, samples, width):
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 5
    scene.cycles.transparent_max_bounces = 12
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 4
    scene.cycles.sample_clamp_indirect = 4.5
    scene.cycles.use_denoising = False
    scene.cycles.adaptive_threshold = .016
    scene.cycles.adaptive_min_samples = max(4, samples//5)
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.render.film_transparent = True
    scene.render.resolution_x = width
    scene.render.resolution_y = int(width * .69)
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filepath = str(path)
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = -.96
    world = bpy.data.worlds.new('Sweep')
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes.get('Background')
    background.inputs['Color'].default_value = (.867, .908, .988, 1.)
    background.inputs['Strength'].default_value = .45
    size = max(extent)
    pivot = Vector((0, 0, extent.z*.43))
    camera(scene, extent, .69, path.stem)
    finish_for_camera(materials)

    # Each rectangular source is also a reflection card. Space them to
    # leave dark bands in the lacquer between the crown and shoulder.
    for name, xyz, energy, w, h, tint in [
        ('Canopy', (-.39, -.49, 1.29), 71, 1.15, .82, (1, .952, .886)),
        ('Side bank', (1.11, -.06, .61), 26, 1.56, .19, (.82, .91, 1)),
        ('Rear edge', (-.43, 1.21, .68), 69, 1.41, .192, (.78, .90, 1)),
        ('Bonnet sweep', (-.83, -.39, .71), 14, .33, 1.09, (1, .983, .95)),
        ('Camera bounce', (.46, -1.28, .165), 6, .71, .39, (1, .976, .936)),
        ('Door edge', (1.03, .97, .082), 8, .142, .91, (1, .929, .837)),
        ('Rake', (-.83, .884, .136), 5, .19, 1.01, (.85, .91, 1)),
        ('Low bounce', (1.045, -.59, -.167), 3.5, .98, .224, (.95, .977, 1)),
    ]:
        lamp = bpy.data.lights.new(name, 'AREA')
        lamp.shape = 'RECTANGLE'
        lamp.energy = energy * size ** 2
        lamp.color = tint
        lamp.size = size * w
        lamp.size_y = size * h
        obj = bpy.data.objects.new(name, lamp)
        scene.collection.objects.link(obj)
        obj.location = pivot + Vector(xyz)*size
        obj.rotation_euler = (pivot-obj.location).to_track_quat('-Z','Y').to_euler()

    bpy.ops.mesh.primitive_plane_add(size=size * 35, location=(0, 0, -.0002))
    floor = bpy.context.object
    floor.is_shadow_catcher = True
    m = bpy.data.materials.new('Porcelain floor')
    m.diffuse_color = (.73, .75, .78, 1)
    floor.data.materials.append(m)
    bpy.ops.render.render(write_still=True)
