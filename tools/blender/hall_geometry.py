"""Modelling primitives for the local gallery. Units are metres."""

import math
from functools import lru_cache

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree


PI = math.pi
TAU = math.tau
sin, cos = math.sin, math.cos
XYZ = Matrix.Identity(3)
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
SIGNS = (-1, 1)
INDEX = {}
ACTIVE = PARENT = "frame"
ASSEMBLY_MAP = {}
ARTICULATED = {}
# Enabled only by the dedicated close inspection build, never by the tour.
FINE = False


def part(name):
    global ACTIVE, PARENT
    ACTIVE = PARENT = ASSEMBLY_MAP.get(name, name)


def component(name=None, moving=False):
    """Retain wheel and steering pivots inside the gallery's axle groups."""
    global ACTIVE
    if ASSEMBLY_MAP:
        ACTIVE = name or PARENT
    elif moving:
        assert name and name not in ARTICULATED
        ARTICULATED[name] = PARENT
        ACTIVE = name
    else:
        ACTIVE = PARENT


def add(vertices, faces, material, center=(0, 0, 0), rotation=XYZ, smooth=False):
    verts, polys, slots, normals = INDEX.setdefault(ACTIVE, ([], [], [], []))
    offset, c = len(verts), Vector(center)
    verts.extend(tuple(c + rotation @ Vector(v)) for v in vertices)
    polys.extend(tuple(offset + i for i in face) for face in faces)
    slots.extend([material] * len(faces))
    normals.extend([smooth] * len(faces) if isinstance(smooth, bool) else smooth)


def rot(x=0, y=0, z=0):
    return Euler((x, y, z)).to_matrix()


@lru_cache(maxsize=512)
def block(size, radius, segments):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector([a * b for a, b in zip(v.co, size)])
    if radius > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(radius, min(size) * .46),
                        segments=segments, profile=.5, affect='EDGES')
    bm.verts.index_update()
    result = [tuple(v.co) for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return result


def box(c, dims, m, radius=0, r=XYZ, n=3):
    if FINE and radius > .003:
        n += 2 if radius > .016 else 1
    v, f = block(tuple(dims), radius, n)
    add(v, f, m, c, r, smooth=radius > 0 and n > 1)


def cylinder(a, b, radius, m, n=20, end=None):
    if FINE and n >= 9:
        n += (n // 4) * 2
    d = Vector(b) - Vector(a)
    if d.length < 1e-6:
        raise ValueError("zero axis")
    end = radius if end is None else end
    vertices = [(r * cos(TAU * i / n), r * sin(TAU * i / n), z)
                for r, z in ((radius, 0), (end, d.length)) for i in range(n)]
    faces = [(i, (i+1) % n, n + (i+1) % n, n+i) for i in range(n)]
    faces += [tuple(reversed(range(n))), tuple(range(n, n*2))]
    add(vertices, faces, m, a, Z.rotation_difference(d).to_matrix(), [True]*n + [False]*2)


def rod(points, radius, material, n=12):
    for a, b in zip(points, points[1:]):
        cylinder(a, b, radius, material, n)


def disc(c, axis, depth, radius, m, n=32):
    v = axis.normalized() * (depth * .5)
    cylinder(Vector(c)-v, Vector(c)+v, radius, m, n)


def spin(c, profile, material, n=56, axis=X):
    """Continuous closed radial profile around the specified axle."""
    if FINE and n >= 16:
        n *= 2
    vertices = [(x, r*cos(TAU*i/n), r*sin(TAU*i/n)) for x, r in profile for i in range(n)]
    faces = []
    for j in range(len(profile)):
        y, t = j*n, (j+1) % len(profile)*n
        for i in range(n):
            k = (i+1) % n
            faces.append((y+i, y+k, t+k, t+i))
    add(vertices, faces, material, c, X.rotation_difference(axis).to_matrix(), True)


def ring(c, radius, wire, m, axis=X, n=48):
    steps = 12 if FINE and wire >= .006 else 8
    spin(c, [(wire * sin(TAU*i/steps), radius + wire * cos(TAU*i/steps)) for i in range(steps)], m, n, axis)



def vertices():
    return INDEX[ACTIVE][0]


def skin(rings, m, smooth=True, closed=True):
    """Join a sequence of compatible edge loops. Caps keep their own normals."""
    size = len(rings[0])
    assert len(rings) >= 2 and all(len(r) == size for r in rings)
    points = [p for r in rings for p in r]
    quads = []
    for j in range(len(rings)-1):
        for k in range(size):
            u, v = j*size+k, j*size+(k+1) % size
            quads.append((u, v, v+size, u+size))
    normals = [smooth]*len(quads)
    if closed:
        quads += [tuple(reversed(range(size))), tuple(range(len(points)-size, len(points)))]
        normals += [False, False]
    add(points, quads, m, smooth=normals)


def surface_snapshot():
    """Intersect later assembly details with the shell built so far."""
    verts, faces, _, _ = INDEX[ACTIVE]
    return BVHTree.FromPolygons(verts, faces)


def plate(boundary, offset, m, edge=0, segments=2):
    """Extrude a planar outline, optionally rounding the machined edges."""
    n = len(boundary)
    rows = [[tuple(Vector(v) + sign*.5*Vector(offset)) for v in boundary] for sign in SIGNS]
    if not edge:
        skin(rows, m, False)
        return
    bm = bmesh.new()
    verts = [bm.verts.new(v) for row in rows for v in row]
    bm.faces.new(verts[:n][::-1])
    bm.faces.new(verts[n:])
    for i in range(n):
        k = (i+1) % n
        bm.faces.new([verts[i], verts[k], verts[k+n], verts[i+n]])
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=edge, segments=segments,
                    clamp_overlap=True, profile=.5, affect='EDGES')
    bm.verts.index_update()
    add([tuple(v.co) for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces],
        m, smooth=True)
    bm.free()


def tubing(path, radius, m, sides=10, rounds=3, bend=.24):
    """A continuous bent tube, including the transitions into each elbow."""
    v = list(map(Vector, path))
    if FINE:
        sides += sides // 2
        rounds += 3
    if len(v) == 2:
        cylinder(*v, radius, m, sides)
        return
    p = [v[0]]
    for a, b, c in zip(v, v[1:], v[2:]):
        left, right = b.lerp(a, bend), b.lerp(c, bend)
        for j in range(rounds+1):
            t = j/rounds
            p.append(left.lerp(b, t).lerp(b.lerp(right, t), t))
    p.append(v[-1])
    rows = []
    basis = (p[1]-p[0]).orthogonal()
    for j, c in enumerate(p):
        tangent = (p[min(j+1, len(p)-1)]-p[max(j-1, 0)]).normalized()
        normal = tangent.cross(basis).normalized()
        basis = normal.cross(tangent).normalized()
        rows.append([c + radius*(basis*cos(i*TAU/sides) + normal*sin(i*TAU/sides))
                     for i in range(sides)])
    skin(rows, m)


def bolt(center, axis, radius, m='steel', washer='satin'):
    """The hexagon must keep its six flats. Add a turned washer under it."""
    axis = axis.normalized()
    loc = Vector(center)
    if FINE:
        from hall_precision import hex_head
        hex_head(loc, axis, radius, m, washer)
        return
    if washer:
        disc(loc, axis, radius*.26, radius*1.19, washer, 12)
    disc(loc + axis * (radius*.46), axis, radius*.75, radius, m, 6)


def lettering(text, position, width, height, depth, m, typeface=None):
    """Project a raised or printed legend onto a local surface.

    position(u, v, z) maps centred horizontal and vertical offsets and relief
    into the assembly, including curved sidewalls. Use Blender's built-in type.
    """
    font = bpy.data.curves.new('Mark', 'FONT')
    if typeface:
        font.font = typeface
    font.body = text
    font.resolution_u = 3
    font.extrude = depth*.5
    font.fill_mode = 'BOTH'
    source = bpy.data.objects.new('Lettering', font)
    bpy.context.collection.objects.link(source)
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = source.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    try:
        xx = [v.co.x for v in mesh.vertices]
        yy = [v.co.y for v in mesh.vertices]
        cx, cy = .5*(max(xx)+min(xx)), .5*(max(yy)+min(yy))
        sx, sy = width/(max(xx)-min(xx)), height/(max(yy)-min(yy))
        add([position((v.co.x-cx)*sx, (v.co.y-cy)*sy, v.co.z) for v in mesh.vertices],
            [tuple(p.vertices) for p in mesh.polygons], m)
    finally:
        evaluated.to_mesh_clear()
        bpy.data.objects.remove(source, do_unlink=True)
        bpy.data.curves.remove(font)
