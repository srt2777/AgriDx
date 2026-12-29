"""Rebuild the original, unbranded campus display models with Blender 4.3.
Run from the repository root. See tools/blender/HALL.md for sources, scales
and limitations. Blender axes: X lateral, -Y forward, Z up. Input in metres.
Each independently inspectable assembly is one named mesh. No remote assets.
"""
import argparse
import math
import sys
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

PI = math.pi
TAU = math.tau
sin, cos = math.sin, math.cos
XYZ = Matrix.Identity(3)
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
SIGNS = (-1, 1)
ROOT = Path(__file__).resolve().parents[2]
INDEX = {}
MATERIALS = {}
ACTIVE = "frame"


def part(name):
    global ACTIVE
    ACTIVE = name


def mat(key, color, metallic=0.15, roughness=0.43, alpha=1.0):
    tint = [((int(color[i:i + 2], 16) / 255 + .055) / 1.055) ** 2.4 for i in (0, 2, 4)]
    material = bpy.data.materials.new(key)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*tint, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    if alpha < 1:
        shader.inputs["Alpha"].default_value = alpha
        material.surface_render_method = 'BLENDED'
    material.diffuse_color = (*tint, alpha)
    material.use_backface_culling = False
    MATERIALS[key] = material


def palette(body, rim, trim):
    mat("paint", body, .28, .28)
    mat("rim", rim, .32, .32)
    mat("trim", trim, .32, .29)
    mat("shell", "e9eee4", .22, .37)
    mat("rubber", "202627", .02, .86)
    mat("lug", "303839", .02, .79)
    mat("steel", "879691", .60, .31)
    mat("light", "dae2dc", .53, .28)
    mat("axle", "35403d", .41, .54)
    mat("black", "17201f", .28, .46)
    mat("amber", "f9a11d", .11, .20)
    mat("lamp", "e5faf8", .16, .17)
    mat("red", "d8371e", .32, .28)
    mat("glass", "3d7278", .28, .19, .56)
    mat("screen", "163a3d", .26, .24)
    mat("track", "91f0c1", .1, .36)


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
    v, f = block(tuple(dims), radius, n)
    add(v, f, m, c, r)


def cylinder(a, b, radius, m, n=20, end=None):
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
    vertices = [(x, r*cos(TAU*i/n), r*sin(TAU*i/n)) for x, r in profile for i in range(n)]
    faces = []
    for j in range(len(profile)):
        y, t = j*n, (j+1) % len(profile)*n
        for i in range(n):
            k = (i+1) % n
            faces.append((y+i, y+k, t+k, t+i))
    add(vertices, faces, material, c, X.rotation_difference(axis).to_matrix(), True)


def ring(c, radius, wire, m, axis=X, n=48):
    spin(c, [(wire * sin(TAU*i/8), radius + wire * cos(TAU*i/8)) for i in range(8)], m, n, axis)


def tire(c, radius, width, side, rim="rim", lugs=20, bolts=8, detailed=True):
    """Rounded shoulders, dished pressed rim and opposed chevron tread."""
    rr, hw = radius, width / 2
    r = .565 * rr
    spin(c, [(u*hw, v*rr) for u, v in ((-1,.66),(-1,.74),(-.93,.86),(-.82,.925),
         (-.6,.951),(.6,.951),(.82,.925),(.93,.86),(1,.74),(1,.66),(.95,.59),
         (.86,.55),(-.86,.55),(-.95,.59))], "rubber", 64 if detailed else 36)
    crown = .97 * rr
    for i in range(lugs):
        for sign in SIGNS:
            a = TAU * (i + sign*.08) / lugs
            h = rot(x=a)
            # Mirror the tread on each half, keeping the centre of the V continuous.
            box(Vector(c) + h @ Vector((sign * .43*hw, 0, crown)),
                (hw*1.06, rr*.097, rr*.066), "lug", .012 if detailed else 0,
                h @ rot(0, .08*sign, sign*.43), 1)
    def point(offset):
        return Vector(c) + X * (side * offset * hw)
    disc(c, X, width*.53, r*.968, "axle", 48)
    spin(c, [(u*hw*side,v*r) for u,v in ((.31,.3),(.62,.72),(.96,.85),(1,.97),
         (1,1.04),(.65,1.04),(-.84,1.02),(-.88,.68),(-.85,.3))], rim, 56 if detailed else 28)
    disc(point(.791), X, .33*hw, .73*r, rim, 40)
    disc(point(.97), X, .37*hw, .4*r, "axle", 32)
    disc(point(1.18), X, .17*hw, .31*r, rim, 28)
    if detailed:
        ring(point(.98), r, .017*rr, "light")
        ring(point(.985), rr*.686, .008*rr, "lug")
        for i in range(bolts):
            a = TAU * i / bolts
            hub = point(1.19) + Vector((0, cos(a), sin(a))) * (.31*r)
            disc(hub, X, .064*rr, .028*rr, "light", 6)
            slot = point(.962) + Vector((0, cos(a), sin(a))) * (.56*r)
            disc(slot, X, .025*rr, .055*rr, "axle", 16)


def arch(x, y, z, radius, width, start, stop, m):
    # A rolled fender has a real back and lip, not a one-sided sheet.
    verts, faces = [], []
    segments = 32
    for i in range(segments+1):
        a = start + (stop-start)*i/segments
        for dx, r in [(-1, radius), (1, radius), (1, radius+.039), (-1, radius+.039)]:
            verts.append((x + dx*width/2, y + r*sin(a), z + r*cos(a)))
    for i in range(segments):
        for j in range(4):
            a, b = i*4+j, i*4+(j+1)%4
            faces.append((a, b, b+4, a+4))
    faces += [(3,2,1,0), tuple(range(len(verts)-4, len(verts)))]
    add(verts, faces, m, smooth=[True]*(4*segments)+[False]*2)


def hood(sections, material="paint"):
    verts, faces = [], []
    for y, width, bottom, top in sections:
        # Continuous chamfered contours with rounded shoulder highlights.
        for u,v in ((-1,.13),(-1,.77),(-.99,.85),(-.96,.91),(-.91,.96),(-.84,.99),
                    (-.68,1),(.68,1),(.84,.99),(.91,.96),(.96,.91),(.99,.85),
                    (1,.77),(1,.13),(.93,.04),(.8,0),(-.8,0),(-.93,.04)):
            verts.append((u*width/2,y,bottom+v*(top-bottom)))
    k = len(verts)//len(sections)
    for i in range(len(sections)-1):
        for j in range(k):
            a, b = i*k+j, i*k+(j+1)%k
            faces.append((a,a+k,b+k,b))
    faces += [tuple(range(k)),tuple(reversed(range(len(verts)-k,len(verts))))]
    add(verts, faces, material, smooth=[True]*(len(faces)-2)+[False,False])


def cab(center_y, bottom, height, width, depth, top="paint", mr47=False):
    y, z, w, d = center_y, bottom, width / 2, depth / 2
    part("cab")
    box((0,y,z+.045),(width,depth,.105),"axle",.035)
    box((0,y,z+height-.12),(width+.1,depth+.13,.11),"black",.054)
    box((0,y,z+height-.053),(width+.17,depth+.21,.121),top,.059,n=5)
    for s in SIGNS:
        # Sloped front posts. Side panes have a door stile and a grab bar.
        for front in SIGNS:
            cylinder((s*w,y+front*d,z), (s*(w-.055),y+front*(d-.085),z+height-.135), .042, "black", 12)
            box((s*w*.72,y+front*(d+.064),z+height-.125),(.19,.054,.083),"lamp",.026)
        cylinder((s*w,y+.23*d,z+.07),(s*(w-.046),y+.23*d,z+height-.121),.026,"black",12)
        box((s*(w-.027),y,z+height*.487),(.013,depth-.115,height-.245),"glass",.004,
            rot(0,-s*.034,0),1)
        rod([(s*w,y-.25*d,z+.46),(s*(w+.082),y-.25*d,z+.46),
             (s*(w+.082),y-.25*d,z+.78),(s*w,y-.25*d,z+.78)],.018,"steel")
        box((0,y+s*(d-.043),z+height*.486),(width-.11,.013,height-.235),"glass",.004,
            rot(s*.057,0,0),1)
        rod([(s*w,y-d+.12,z+height-.19),(s*(w+.353),y-d-.06,z+height-.21),
             (s*(w+.39),y-d-.06,z+height-.38)],.021,"black")
        box((s*(w+.39),y-d-.06,z+height-.45),(.163,.062,.265),"black",.026)
        box((s*(w+.39),y-d-.022,z+height-.45),(.139,.011,.239),"steel",.004)
        box((s*w*.89,y+d+.01,z+.16),(.075,.08,.08),"red",.013)
    # Windscreen wiper and amber warning beacon.
    rod([(-.09,y-d-.016,z+.19),(.21,y-d+.01,z+.88),(.23,y-d+.022,z+1.05)],.012,"black",8)
    rod([(.13,y-d-.03,z+.45),(.27,y-d+.014,z+height-.2)],.014,"black",8)
    if mr47:
        # Roof surface is the reference for 500A-1. Omit optional beacon.
        box((0,y,z+height+.008),(width-.13,depth-.49,.054),"paint",.026,n=5)
        for s in SIGNS:
            rod([(s*w*.61,y-.533,z+height+.016),(s*w*.69,y+.398,z+height+.016)],
                .013,"paint",10)
            for pos in SIGNS:
                box((s*w*.91,y+pos*(d+.059),z+height-.125),(.068,.069,.083),"lamp",.019)
            # Door frame, front post handle and belt line.
            oy = y - .716*d
            rod([(s*w,oy,z+.048),(s*(w+.073),oy-.037,z+.188),
                 (s*(w+.046),oy-.022,z+1.06),(s*w,oy,z+1.143)],.016,"black")
            rod([(s*w,y-d,z+.125),(s*w,y-.13,z+.125),
                 (s*(w-.018),y+.28,z+.455)],.026,"black")
    else:
        beacon=(w*.77, y+d*.61, z+height+.033)
        disc(beacon,Z,.078,.081,"black")
        disc(Vector(beacon)+Z*.091,Z,.122,.067,"amber")
    part("interior")
    # Seat, control pedals, steering column, wheel and armrest monitor.
    box((0,y+.115,z+.24),(.36,.43,.36),"axle",.04)
    box((0,y+.125,z+.434),(.565,.525,.132),"black",.061)
    box((0,y+.35,z+.735),(.54,.127,.604),"axle",.057,rot(x=-.13))
    box((0,y+.39,z+1.05),(.338,.128,.165),"black",.044)
    for s in SIGNS:
        box((s*.296,y+.12,z+.662),(.089,.41,.066),"black",.027)
        box((s*.174,y-.32,z+.116),(.106,.19,.033),"steel",.01)
    column = Vector((0,y-.29,z+.727))
    cylinder((0,y-.45,z+.12),column,.046,"black")
    axis = Vector((0,.35,1)).normalized()
    ring(column,.196,.021,"black",axis)
    for i in range(3):
        a=i*TAU/3
        cylinder(column,column+(X*cos(a)+axis.cross(X)*sin(a))*.19,.013,"axle")
    disc(column,axis,.037,.046,"steel")
    box((.406,y-.266,z+.719),(.245,.048,.186),"black",.021,rot(x=-.18,z=.3))
    box((.4,y-.239,z+.712),(.2,.017,.146),"screen",.008,rot(x=-.18,z=.3))


def front_linkage():
    """Optional front hitch on the illustrated MR47, not the ballast pack."""
    part("frontHitch")
    box((0,-2.325,.815),(.823,.361,.48),"paint",.067,n=5)
    disc((0,-2.53,.815),Y,.135,.173,"paint",40)
    disc((0,-2.602,.815),Y,.113,.126,"trim",36)
    disc((0,-2.666,.815),Y,.051,.067,"axle",28)
    cylinder((-.477,-2.411,.723),(.477,-2.411,.723),.061,"axle")
    for s in SIGNS:
        x = .38*s
        box((x,-2.301,.863),(.126,.281,.416),"paint",.032,rot(x=.132))
        # Lift arms with open space between the eyes. Preserve the front
        # station at -2.893 m; the lower rear linkage reaches +2.687 m.
        rod([(x,-2.396,.72),(x*1.08,-2.631,.815),(x*1.12,-2.795,.948)],.061,"paint",24)
        ring((x*1.12,-2.785,1.014),.083,.025,"paint",n=36)
        cylinder((x,-2.271,1.037),(x*1.05,-2.562,.812),.046,"black",16)
        cylinder((x*1.05,-2.562,.812),(x*1.09,-2.649,.81),.029,"light",16)
        for y,z in ((-2.307,1.009),(-2.414,.72)):
            disc((x*1.13,y,z),X,.04,.036,"steel",12)
        rod([(x*.62,-2.28,.7),(x*.62,-2.56,.798),(x*.46,-2.481,1.023)],.022,"black")
    # Upright stowed top link.
    cylinder((0,-2.456,1.),(0,-2.606,1.327),.046,"paint")
    cylinder((0,-2.606,1.327),(0,-2.664,1.461),.029,"light")
    ring((0,-2.68,1.487),.052,.018,"black",n=28)


def mr47_hood():
    # OMAL249104 covers several variants. Use the side elevation and
    # the overview to place the wraparound lamps and swept side intakes.
    hood([(-2.374,.768,1.038,1.822),(-2.351,.892,.977,1.869),
          (-2.231,.993,.973,1.917),(-2.,1.024,.95,1.955),
          (-1.624,1.036,.957,1.986),(-1.295,1.062,.987,2.024),
          (-.77,1.145,1.06,2.065),(-.315,1.16,1.146,2.066),
          (-.119,1.152,1.15,2.036)])
    # Radiator area with a shallow wrap onto the sides.
    box((0,-2.38,1.434),(.797,.058,.675),"black",.026,n=5)
    for j in range(21):
        box((0,-2.412,1.106+j*.025),(.712,.022,.009),"axle",.004,n=1)
    for s in SIGNS:
        # Side wings taper in to the lamps and away from the wheel arch.
        for y,xx,z,height in [(-2.324,.465,1.446,.592),(-2.206,.5,1.488,.545),
                               (-2.094,.506,1.526,.481),(-1.982,.51,1.562,.419)]:
            box((xx*s,y,z),(.043,.13,height),"axle",.016,rot(x=-.021,z=-s*.04),2)
        for j in range(8):
            box((s*(.499+j*.004),-2.25+j*.048,1.554+j*.013),
                (.021,.014,.356-j*.011),"black",.005,rot(x=-.144),1)
        box((s*.277,-2.408,1.707),(.346,.105,.172),"steel",.043,rot(y=-s*.079,z=s*.126),5)
        for x,y,z,r in [(.198,-2.462,1.695,.067),(.34,-2.443,1.711,.058)]:
            disc((x*s,y,z),Y,.058,r,"light",32)
            disc((x*s,y-.032,z),Y,.028,r*.746,"lamp",32)
            ring((x*s,y-.043,z),r*.812,.007,"steel",Y,32)
        box((s*.445,-2.356,1.739),(.072,.176,.106),"lamp",.033,rot(z=-s*.3))
        disc((s*.293,-2.428,1.213),Y,.036,.082,"black",28)
        disc((s*.293,-2.451,1.213),Y,.018,.052,"trim",24)
        rod([(s*.441,-2.344,1.819),(s*.501,-2.062,1.872),
             (s*.526,-1.369,1.92),(s*.574,-.746,1.955),
             (s*.577,-.235,1.956)],.026,"trim",12)
        for j in range(2):
            yp=-1.171+.168*j
            box((s*(.551+.013*j),yp,1.637),(.038,.139,.421),"black",.016,rot(x=-.246,z=-s*.044))
            for i in range(7):
                box((s*(.571+.013*j),yp-.034+i*.012,1.511+i*.042),
                    (.017,.113,.013),"steel",.003,rot(y=-s*.062),1)
        rod([(s*.517,-1.836,1.182),(s*.551,-1.287,1.376),
             (s*.585,-.728,1.33),(s*.579,-.295,1.328)],.029,"paint")
    # Recessed crown panel.
    box((0,-.535,2.058),(.712,.486,.029),"paint",.014,n=5)


def tractor(wheelbase=2.8, rear_radius=.963, front_radius=.739, wheel_track=1.904,
            style=0, mr47=False, length=None, front_track=None, fender=None):
    rear, front = wheelbase/2, -wheelbase/2
    part("frame")
    box((0,0,.768),(.78,4.62,.353),"axle",.066)
    box((0,-1.42,1.07),(1.04,1.42,.398),"black",.052)
    box((0,.79,1.192),(1.55,1.726,.125),"axle",.035)
    if mr47:
        front_linkage()
        part("frame")
    else:
        # Ballast carrier and removable suitcase weights.
        # Leave the axles fixed. Fit length between the rear hitch ring
        # and the forward face of the weight pack by extending its carrier.
        reach = length - (rear + 1.21 + .053 + .024) - 2.727 if length else 0.
        box((0,-2.51-reach/2,.65),(1.12,.39+reach,.145),"axle",.04)
        for i in range(12):
            box(((i-5.5)*.079,-2.517-reach,.871),(.069,.42,.38),"black",.023,n=2)
        cylinder((-.49,-2.635-reach,.979),(.49,-2.635-reach,.979),.032,"steel")
    for s in SIGNS:
        box((s*.562,-.128,.82),(.36,.79,.556),"black",.086)
        box((s*.671,-.145,1.12),(.212,.73,.062),"steel",.02)
        rod([(s*.785,-.379,1.214),(s*.915,-.379,.48),
             (s*.915,.143,.48),(s*.8,.143,1.214)],.027,"axle")
        for i in range(3):
            box((s*(.93-.052*i),-.122,.49+.244*i),(.279,.554,.051),"steel",.012,n=2)
            for j in range(5):
                box((s*(.952-.052*i),-.122+.092*(j-2),.519+.244*i),(.192,.043,.01),"black")
    for name, cy, rad, width, track in [("rear",rear,rear_radius,.65 if mr47 else .548,wheel_track),
                                          ("front",front,front_radius,.54 if mr47 else .425,front_track or wheel_track*.978)]:
        part(name)
        cylinder((-track/2,cy,rad),(track/2,cy,rad),.124,"axle",32)
        disc((0,cy,rad),X,.424,.236,"axle",32)
        for s in SIGNS:
            x = s*track/2
            tire((x,cy,rad),rad,width,s,lugs=22 if name=="rear" else 18)
            if name=="front":
                arch(x,cy,rad,rad+.073,width+.027,-.58,1.06,"paint" if mr47 else "black")
                cylinder((x*.74,cy,rad),(x*.763,cy+.135,rad*2+.048),.029,"black")
                rod([(0,cy+.194,rad),(x*.7,cy+.19,rad),(x*.77,cy,.65)],.03,"steel")
            else:
                arch(x,cy,rad,rad+.077,fender or width+.109,-.837,.98,"paint")
                box((x,cy+.674,1.767),(.39,.074,.112),"black",.019)
                box((x,cy+.724,1.77),(.268,.033,.076),"red",.012)
                box((x+s*.124,cy+.731,1.77),(.079,.033,.077),"amber",.012)
    part("hood")
    if mr47:
        mr47_hood()
    else:
        nose = .915 + .036*style
        hood([(-2.37,nose*.89,1.036,1.748),(-2.327,nose*.98,1.0,1.816),
              (-2.19,nose*1.05,.99,1.864),(-1.62,1.03,1.025,1.902),
              (-.82,1.131,1.124,1.965),(-.113,1.167,1.165,2.018)])
        # Recessed induction grille, louvres, side intake, paired road lights.
        box((0,-2.376,1.335),(.768,.067,.529),"black",.031)
        for j in range(13):
            box((0,-2.414,1.119+j*.035),(.684,.034,.01),"axle",.004,n=1)
        box((0,-2.395,1.665),(.849,.046,.173),"black",.018)
        for s in SIGNS:
            box((s*.286,-2.421,1.67),(.242,.054,.11),"lamp",.026,rot(y=-.112*s))
            box((s*.383,-2.451,1.66),(.046,.019,.082),"amber",.008)
            box((s*.527,-1.252,1.662),(.054,1.805,.071),"trim",.013,
                rot(.061,0,-s*.053))
            box((s*.548,-.909,1.415),(.037,.631,.249),"black",.016,rot(0,0,-s*.046))
            for j in range(10):
                box((s*(.56+j*.003),-1.166+j*.057,1.421),(.021,.018,.204),"axle",.004,rot(x=-.263),1)
    part("exhaust")
    box((.621,-.317,1.486),(.226,.279,.741),"axle",.046)
    cylinder((.626,-.305,1.47),(.626,-.305,2.616),.094,"steel",28)
    for i in range(9):
        disc((.626,-.305,1.79+i*.09),Z,.033,.102,"black")
    pipe_y = -.487 if mr47 else -.118
    pipe_z = 2.93 if mr47 else 3.057
    rod([(.626,-.305,2.595),(.626,-.305,pipe_z-.094),(.626,pipe_y,pipe_z)],.067,"black",20)
    disc((.626,-.305,2.7),Z,.086,.083,"steel")
    if mr47:
        cab(.754,1.185,1.83,1.407,1.584,mr47=True)
    else:
        cab(.778,1.203,1.848,1.49,1.629, "shell" if style==0 else "paint")
    part("hitch")
    # PTO stub and upper/lower linkage triangles below the rear window.
    box((0,rear+.381,.979),(.681,.534,.686),"axle",.096)
    disc((0,rear+.681,.776),Y,.226,.098,"trim",36)
    cylinder((0,rear+.711,1.284),(0,rear+1.163,1.096),.042,"steel",18)
    for s in SIGNS:
        x=s*.383
        rod([(x,rear+.056,.78),(x,rear+.773,.526),(x*1.29,rear+1.191,.506)],.047,"black")
        cylinder((x,rear+.365,1.232),(x,rear+.813,.526),.042,"steel")
        cylinder((x,rear+.343,1.257),(x,rear+.649,.77),.056,"axle")
        ring((x*1.29,rear+1.21,.51),.053,.024,"steel",n=24)
        rod([(x*.6,rear+.438,1.3),(x*.53,rear+.656,1.46),
             (x*.53,rear+.747,1.182)],.017,"rubber")
        disc((x*.53,rear+.75,1.188),Y,.066,.041,"red")


def combine(tracked=False):
    # A full-feed rice harvester uses two track frames and a canopy.
    # Wheeled grain combines put the driven axle near the header.
    wheel = .565
    part("frame")
    box((0,.284,.794),(1.74,3.525,.488),"axle",.072)
    if tracked:
        for s in SIGNS:
            part("tracks")
            x = s*.76
            disc((x,-.56,.46),X,.353,.347,"axle")
            disc((x,1.409,.46),X,.353,.347,"axle")
            for cy,cz,rr in [(-.56,.46,.343),(1.409,.46,.343)]+[(.29*j-.303,.209,.143)for j in range(6)]:
                disc((x,cy,cz),X,.34,rr,"black",36)
                disc((x+s*.183,cy,cz),X,.061,rr*.791,"rim",36)
                disc((x+s*.214,cy,cz),X,.037,rr*.39,"steel",24)
                ring((x+s*.22,cy,cz),rr*.632,.009,"axle",n=24)
            # Straight runs and two semicircular return arcs of the rubber belt.
            for a in range(20):
                for side in SIGNS:
                    z=.449+side*.39
                    box((x,-.51+.0984*a,z),(.51,.106,.089),"rubber",.008,n=1)
                    box((x,-.51+.0984*a,z+side*.047),(.473,.056,.023),"lug",.006,n=1)
            for start,side in ((-.56,-1),(1.41,1)):
                for j in range(14):
                    a=side*PI*(j+.5)/14
                    rr=.39
                    box((x,start+rr*sin(a),.449+rr*cos(a)),(.51,.096,.089),"rubber",.01,rot(x=-a),1)
                    box((x,start+.437*sin(a),.449+.437*cos(a)),(.471,.058,.024),"lug",.008,rot(x=-a),1)
            box((x,.436,.963),(.555,2.675,.107),"black",.026)
    else:
        for axle, y, rad, width, track in [('front',-.707,wheel,.573,1.986),('rear',1.773,.401,.364,1.932)]:
            part(axle)
            disc((0,y,rad),X,track,.125,"axle")
            for s in SIGNS:
                tire((s*track*.5,y,rad),rad,width,s,lugs=19 if axle=='front' else 15,detailed=axle=='front')
    part("body")
    box((0,.586,1.391),(2.04,3.33,.954),"shell" if tracked else "paint",.087)
    box((0,1.289,1.997),(1.992,1.974,.653),"paint",.094)
    box((0,2.319,1.679),(1.699,.287,1.137),"black",.049)
    for j in range(15):
        box((0,2.47,1.202+.067*j),(1.427,.037,.027),"axle",.012,n=1)
    for s in SIGNS:
        box((s*1.046,.63,1.61),(.063,2.936,.613),"paint",.024)
        box((s*1.084,.611,1.711),(.025,2.934,.132),"trim",.01)
        box((s*.865,2.431,1.916),(.165,.067,.119),"red",.026)
        for j in range(15):
            box((s*1.044,1.148+.053*j,2.099),(.058,.029,.301),"axle",.01,rot(x=.133),1)
    part("bin")
    # Flared grain tank with an open rim, sloped floor and sampling screen.
    box((.019,.53,2.245),(1.948,1.761,.41),"paint",.064)
    for s in SIGNS:
        box((s*.974,.538,2.621),(.079,1.775,.561),"black",.017,rot(y=.138*s))
        box((0,.539+s*.863,2.62),(1.941,.072,.557),"axle",.016,rot(x=-s*.125))
        box((0,.547+s*.924,2.927),(2.066,.059,.061),"steel",.017)
        box((s*1.028,.541,2.927),(.064,1.834,.065),"steel",.019)
    if tracked:
        part("cab")
        box((.554,-1.136,1.212),(.921,1.565,.215),"axle",.044)
        box((.554,-.943,1.594),(.519,.536,.164),"black",.067)
        box((.554,-.701,1.84),(.515,.147,.55),"black",.071,rot(x=-.224))
        box((.539,-1.654,1.683),(.845,.258,.714),"shell",.039)
        for s in SIGNS:
            rod([(.55+s*.409,-.617,1.31),(.55+s*.409,-.506,2.923),
                 (.55+s*.409,-1.971,2.98)],.033,"black")
            cylinder((.55+s*.295,-1.65,1.565),(.55+s*.261,-1.441,1.971),.027,"steel")
            disc((.55+s*.261,-1.441,1.971),Z,.107,.037,"black")
            box((.55+s*.354,-1.919,2.936),(.166,.084,.102),"lamp",.031)
        box((.549,-1.26,3.027),(1.267,1.716,.103),"shell",.049)
        box((-.526,-1.087,1.811),(1.005,1.361,1.263),"shell",.063)
        box((-.531,-1.78,2.021),(.831,.074,.528),"paint",.017)
    else:
        cab(-1.184,1.375,1.599,1.509,1.465,"shell")
        box((0,-1.285,1.315),(1.907,1.507,.156),"axle",.031)
    part("frame")
    for z in [.44,.682,.928,1.172]:
        box((1.161,-1.237,z),(.294,.558,.046),"steel",.014)
    for y in (-1.486,-.976):
        rod([(1.272,y,.392),(1.272,y,1.53),(1.084,y,1.698),(.861,y,1.682)],.028,"axle")
    part("auger")
    pipe_z = 2.714
    cylinder((-1.038,1.435,1.169),(-1.077,1.435,pipe_z),.149,"paint",28)
    cylinder((-1.077,1.436,pipe_z),(-1.117,-2.047,pipe_z+.095),.117,"paint",28)
    rod([(-1.102,-1.957,pipe_z+.09),(-1.111,-2.196,pipe_z+.095),(-1.118,-2.283,pipe_z-.235)],.139,"black",24)
    for y in (-1.33,1.34):
        disc((-1.106,y,pipe_z+.032),Y,.061,.161,"axle",32)
    part("header")
    # A feederhouse connects the cutter to the threshing body.
    span = 2.137 if tracked else 3.06
    center=-2.729
    box((0,-1.729,.827),(1.074,1.523,.47),"axle",.054,rot(x=.192))
    box((0,center,.405),(span,1.003,.212),"paint",.054)
    box((0,center+.442,.694),(span,.121,.662),"paint",.037)
    for s in SIGNS:
        box((s*span*.491,center,.653),(.104,1.139,.475),"paint",.042)
        cylinder((s*span*.491,center-.196,.73),(s*span*.491,center-.971,.407),.137,"trim",12,.023)
        rod([(s*span*.486,center+.419,.725),(s*span*.486,center-.369,1.224)],.046,"black")
    cutting = span if tracked else 2.927
    teeth=round(cutting/.069)
    for i in range(teeth):
        x=(i+.5)*cutting/teeth-cutting/2
        cylinder((x,center-.462,.412),(x,center-.69,.382),cutting/teeth*.49,"light",4,.004)
    part("reel")
    # Six bat bars with individual tines and radial support spiders.
    ry= center-.371
    disc((0,ry,1.208),X,span,.069,"black",28)
    for s in SIGNS:
        disc((s*span*.5,ry,1.208),X,.056,.095,"trim",32)
    for j in range(6):
        a=TAU*j/6
        y=ry+.39*sin(a)
        z=1.208+.39*cos(a)
        disc((0,y,z),X,span*.939,.023,"black",12)
        for i in range(5):
            x=span*(i-2)*.23
            cylinder((x,ry,1.208),(x,y,z),.019,"axle",10)
        for i in range(int(span*5)*2):
            x=(i/(int(span*5)*2-1)-.5)*span*.931
            cylinder((x,y,z),(x,y-.035,z-.132),.007,"black",6)
    part("header")
    disc((0,center+.153,.729),X,span*.929,.128,"axle",32)
    for s in SIGNS:
        last=None
        for j in range(63):
            a=j*.35
            p=(s*(.16+j*(span*.459-.16)/62), center+.153+.187*sin(a),.729+.187*cos(a))
            if last:
                cylinder(last,p,.031,"steel",8)
            last=p


def threshing_unit():
    # In-line rotor. Keep the envelope fixed at 762 x 3124 mm. Pitch,
    # rasp bars and end connections are diagrammatic, not service geometry.
    part("threshing")
    z=1.861
    c=Vector((0,.56,z))
    disc(c,Y,3.124,.094,"steel",48)
    disc(c,Y,3.021,.313,"axle",72)
    for y in (-.912,-.103,.601,1.381,2.035):
        disc((0,y,z),Y,.047,.381,"steel",80)
        ring((0,y,z),.331,.021,"light",Y,64)
    for j in range(3):
        prev=None
        for i in range(41):
            a=TAU*(j/3+i/46)
            y=-.926+i*.0197
            x,h=sin(a),cos(a)
            p=(x*.35,y,z+h*.35)
            if prev:
                cylinder(prev,p,.03,"trim",12)
            prev=p
    for i in range(8):
        for j in range(6):
            a=TAU*(j/6+i*.038)
            box((.335*sin(a),.052+i*.236,z+.335*cos(a)),(.115,.172,.057),
                "light" if i<5 else "paint",.012,rot(y=a)@rot(z=.18),2)
    for y in (-.964,2.087):
        disc((0,y,z),Y,.025,.169,"paint",40)
        for i in range(8):
            a=TAU*i/8
            disc((.131*sin(a),y,z+.131*cos(a)),Y,.051,.018,"light",6)


def grain_combine():
    # S760. Dimensions constrain the 35 ft cutting zone and axial rotor.
    # Wheels, chute position, bodywork and ladders illustrate the layout.
    part("frame")
    for x in (-.787,.787):
        box((x,.41,1.159),(.224,5.96,.347),"axle",.037)
    box((0,.163,1.208),(1.833,4.674,.427),"black",.05)
    for axle,y,r,track in [("front",-1.511,.971,3.13),("rear",2.693,.772,3.201)]:
        part(axle)
        disc((0,y,r),X,track,.178,"axle",40)
        for side in SIGNS:
            if axle=="front":
                # Dual fronts with a visible gap and a bolted spacer.
                tire((side*1.565,y,r),r,.582,side,lugs=23,bolts=10,detailed=False)
                disc((side*1.906,y,r),X,.514,.337,"steel",32)
                tire((side*2.223,y,r),r,.582,side,lugs=23,bolts=10)
            else:
                tire((side*track*.5,y,r),r,.635,side,lugs=21)
    part("body")
    box((0,.517,1.99),(2.518,4.637,1.393),"paint",.165,n=6)
    box((0,2.317,2.672),(2.663,2.491,1.156),"paint",.17,n=5)
    box((0,3.442,2.128),(2.262,.437,1.672),"black",.124,n=5)
    box((0,3.619,2.315),(2.033,.133,.657),"paint",.064)
    for j in range(13):
        box((0,3.691,2.005+.051*j),(1.828,.031,.027),"axle",.012,n=2)
    for side in SIGNS:
        x=side*1.31
        box((x,.994,2.473),(.139,4.585,.926),"paint",.061,n=4)
        box((x*1.059,.808,2.717),(.018,4.163,.109),"trim",.008)
        for j in range(16):
            box((x*1.059,2.143+j*.064,2.304),(.02,.032,.384),"black",.008,rot(x=.145),2)
        box((x,3.324,2.567),(.161,.146,.171),"red",.031)
    # Open upper tank and folded panel seams behind the cab.
    part("bin")
    box((0,.043,2.986),(2.45,2.046,.717),"paint",.093)
    for s in SIGNS:
        box((s*1.273,.023,3.427),(.067,2.162,.939),"axle",.026,rot(y=s*.154))
        box((0,.023+1.071*s,3.427),(2.637,.066,.94),"black",.026,rot(x=-s*.106))
        cylinder((s*1.344,-1.114,3.894),(s*1.344,1.16,3.894),.036,"steel")
        cylinder((-1.344,.023+s*1.137,3.894),(1.344,.023+s*1.137,3.894),.036,"steel")
    cab(-2.018,2.094,1.799,2.167,1.757)
    part("frame")
    box((0,-1.981,2.037),(2.886,2.138,.126),"paint",.048)
    for i in range(7):
        z=.341+.249*i
        y=-2.994+.042*i
        box((1.584,y,z),(.469,.154,.052),"steel",.016)
    for x in (1.354,1.821):
        rod([(x,-3.05,.317),(x,-2.727,2.055),(x,-2.643,2.71),
             (x,-2.272,2.74),(x,-2.188,2.023)],.035,"paint")
    box((1.446,-2.507,2.029),(.812,.746,.126),"axle",.028)
    part("auger")
    cylinder((-1.22,-.413,1.681),(-1.52,-.413,3.337),.193,"paint",40)
    disc((-1.52,-.413,3.344),Z,.319,.226,"axle",40)
    cylinder((-1.52,-.413,3.415),(-1.56,6.19,3.614),.17,"paint",40)
    for y in (-.301,.937,3.196,6.06):
        q=(y+.413)/6.603
        disc((-1.52-.04*q,y,3.415+.199*q),Y,.081,.187,"axle",36)
    rod([(-1.56,6.157,3.614),(-1.56,6.36,3.55),(-1.56,6.496,3.212)],.176,"black",32)
    cylinder((-1.56,6.48,3.214),(-1.56,6.531,3.088),.178,"black",32,.211)
    threshing_unit()
    part("feeder")
    box((0,-3.103,1.044),(1.397,1.727,.549),"paint",.044,rot(x=.289))
    for side in SIGNS:
        x=.609*side
        cylinder((x,-2.233,.89),(x,-4.164,.502),.083,"axle",24)
        cylinder((x,-3.482,.638),(x,-4.166,.501),.057,"light",24)
    part("header")
    cutting=35*.3048
    span=cutting+.224
    y=-4.714
    box((0,y,.347),(span,1.422,.172),"paint",.065)
    box((0,y+.651,.792),(span,.126,.846),"paint",.035)
    # Draper belts draw the two halves inwards toward the feeder.
    for s in SIGNS:
        box((s*3.099,y,.452),(4.589,1.171,.061),"black",.013)
        for j in range(19):
            box((s*(.902+j*.239),y,.492),(.031,1.082,.029),"axle",.009,n=2)
        x=s*(cutting/2+.073)
        box((x,y,.626),(.109,1.57,.514),"paint",.043)
        cylinder((x,y-.467,.683),(x,y-1.432,.284),.153,"trim",16,.025)
        rod([(x,y+.559,.947),(x,y-.049,1.611),(x,y-.493,1.376)],.061,"paint")
    disc((0,y+.174,.774),X,1.551,.264,"steel",40)
    for i in range(11):
        ring((-.70+.14*i,y+.174,.774),.263,.016,"black",X,32)
    part("knife")
    box((0,y-.691,.427),(cutting,.127,.059),"steel",.014)
    for i in range(140):
        x=(i+.5)*cutting/140-cutting/2
        cylinder((x,y-.727,.425),(x,y-.973,.365),.037,"light",4,.005)
    part("reel")
    # Six transverse bars; radial supports carry the centre and both ends.
    ry,rz=y-.456,1.344
    disc((0,ry,rz),X,span,.095,"black",48)
    for j in range(6):
        a=TAU*j/6
        yy=ry+.578*sin(a)
        zz=rz+.578*cos(a)
        disc((0,yy,zz),X,cutting,.031,"black",16)
        for i in range(9):
            x=(i-4)*1.303
            cylinder((x,ry,rz),(x,yy,zz),.028,"axle",12)
            if not j:
                ring((x,ry,rz),.561,.018,"axle",X,48)
        for i in range(106):
            x=(i/105-.5)*(cutting-.092)
            cylinder((x,yy,zz),(x,yy-.043,zz-.179),.009,"black",8)


def drill():
    # Xinming 2BF-24. The metering train and hoses are teaching details.
    # Place the 24 centres independently of the outer ground wheels.
    pitch=.15
    part("frame")
    for y in (-.305,.159):
        box((0,y,.544),(3.697,.084,.107),"paint",.012)
    for i in range(9):
        x=(i-4)*.448
        box((x,-.087,.552),(.072,.643,.092),"axle",.009)
    for s in SIGNS:
        cylinder((s*1.229,-.324,.53),(s*.052,-1.265,.398),.055,"paint",12)
        cylinder((s*.58,-.328,.525),(s*.073,-1.096,.426),.039,"axle",12)
        box((s*1.833,-.065,.665),(.099,.592,.438),"paint",.022)
        box((s*1.781,.269,.854),(.106,.042,.072),"red",.014)
    box((0,-1.066,.401),(.141,.608,.1),"axle",.013)
    ring((0,-1.40,.403),.09,.03,"steel",Z,64)
    part("wheel")
    for s in SIGNS:
        # Diameter 900 mm, tread and rim entirely within 4.2 m overall.
        x=s*1.976
        spin((x,0,.45),[(-.124,.426),(-.124,.45),(.124,.45),(.124,.426)],"steel",72)
        for sign in SIGNS:
            ring((x+.097*sign,0,.45),.419,.012,"paint",X,64)
        disc((x,0,.45),X,.187,.083,"paint",40)
        disc((x+s*.094,0,.45),X,.042,.049,"axle",32)
        for i in range(12):
            a=TAU*i/12
            cylinder((x,0,.45),(x,.434*sin(a),.45+.434*cos(a)),.017,"paint",12)
        cylinder((0,0,.45),(x,0,.45),.042,"axle",24)
    part("drive")
    # Drive wheels transmit motion through the chain and shaft.
    for y,z,r in ((0,.45,.161),(.039,.7,.094)):
        disc((1.819,y,z),X,.036,r,"axle",48)
        ring((1.839,y,z),r*.87,.011,"trim",X)
        for i in range(18):
            a=i*TAU/18
            box((1.819,y+r*sin(a),z+r*cos(a)),(.028,.017,.024),"steel",.003,rot(x=-a),1)
    for side in SIGNS:
        cylinder((1.819,side*.167,.45),(1.819,.039+side*.1,.7),.013,"black")
    disc((0,.039,.7),X,3.629,.02,"steel",32)
    part("hopper")
    # Separate seed and fertilizer compartments, transverse lid hinges.
    for y in (-.214,.103):
        box((0,y,.966),(3.568,.296,.23),"paint",.025)
        box((0,y,1.085),(3.614,.309,.048),"trim",.012)
        for x in (-1.486,-.493,.493,1.486):
            rod([(x-.053,y,1.104),(x-.053,y,1.145),(x+.053,y,1.145),(x+.053,y,1.104)],.009,"black")
            box((x,y-.147,.969),(.407,.015,.037),"shell",.006)
    for x in (-1.685,-.549,.549,1.685):
        cylinder((x,.336,.826),(x,.336,1.233),.017,"steel")
    disc((0,.336,1.233),X,3.508,.017,"black",32)
    box((0,.369,.801),(3.536,.205,.058),"steel",.009)
    for i in range(24):
        x=(i-11.5)*pitch
        y=.676-(i%2)*.254
        part("meter")
        for line in (-.214,.103):
            box((x,line,.779),(.097,.133,.154),"axle",.012,n=2)
            disc((x,line,.753),X,.102,.054,"steel",24)
            for j in range(8):
                a=TAU*j/8
                disc((x,line+.051*sin(a),.753+.051*cos(a)),X,.103,.01,"trim",8)
            rod([(x,line,.74),(x,line+.06,.652),(x,y*.682,.435),(x,y,.197)],.017,"rubber",10)
        cylinder((x,-.12,.536),(x,y,.215),.022,"paint")
        part("opener")
        for s in SIGNS:
            disc((x+s*.026,y,.174),Vector((s,-.081,-.084)),.012,.17,"steel" if s>0 else "axle",36)
            disc((x+s*.039,y,.174),X,.018,.057,"black",18)
        part("press")
        cylinder((x,y,.223),(x,1.065,.155),.015,"axle")
        disc((x,1.065,.155),X,.103,.155,"rubber",40)
        for s in SIGNS:
            disc((x+s*.051,1.065,.155),X,.014,.095,"rim",28)


def planter():
    # Illustrative 1795 24Row20 configuration. Four centre wheels and
    # a pair on each folding wing. 20 in between row centres.
    pitch = 20 * .0254
    width = 24 * pitch
    part("frame")
    for y in [-.21,.247]:
        box((0,y,.886),(width+.12,.147,.172),"paint",.019)
    for i in range(9):
        x=width*(i-4)/8
        box((x,0,.843),(.134,.664,.193),"axle",.019)
        box((x,-.298,.878),(.213,.043,.126),"trim",.01)
    for s in SIGNS:
        box((s*(width/2+.055),.091,.975),(.058,.861,.406),"paint",.024)
        rod([(s*width*.164,-.26,.86),(s*.098,-1.459,.694),(s*.098,-2.185,.534)],.079,"axle")
        cylinder((s*width*.133,-.215,.84),(s*.048,-1.396,.681),.061,"paint",16)
        rod([(s*width*.43,-.326,1),(s*width*.31,-1.218,1.121),
             (s*width*.153,-.952,1.081)],.071,"paint")
        box((s*width*.242,0,.977),(.258,.796,.357),"black",.04)
        disc((s*width*.242,-.412,1.027),Y,.071,.103,"steel")
    box((0,-1.077,.743),(.217,1.885,.193),"paint",.025,rot(x=.141))
    ring((0,-2.221,.519),.107,.044,"black",Z)
    part("wheel")
    for side in SIGNS:
        for x in (1.031,1.401,4.73,5.053):
            tire((side*x,-.777,.512),.512,.281,side,lugs=12,detailed=False)
            rod([(side*x,-.76,.531),(side*x,-.539,.831),(side*x,-.191,.85)],.071,"axle")
    part("hopper")
    for side in SIGNS:
        x=side*.844
        # Central seed bins, manifold and assisted delivery fan.
        box((x,-.139,1.743),(1.355,1.249,1.333),"shell",.265,n=5)
        box((x,-.148,1.834),(1.364,1.261,.193),"trim",.061)
        disc((x,-.147,2.436),Z,.106,.472,"black",44)
        ring((x,-.147,2.488),.374,.032,"steel",Z)
        cylinder((x,-.139,1.276),(x,-.139,.943),.446,"axle",24,.188)
        disc((x,-.863,1.333),Y,.286,.323,"paint",36)
        for j in range(4):
            ring((x,-1.02,1.333),.069*(j+1),.012,"black",Y,24)
        for j in range(10):
            a=j*TAU/10
            cylinder((x,-1.028,1.333),(x+.28*cos(a),-1.028,1.333+.28*sin(a)),.008,"black",6)
    for i in range(24):
        x=(i-11.5)*pitch
        y=1.248
        part("meter")
        box((x,.768,1.041),(.316,.587,.493),"paint",.051,n=2)
        box((x,.778,1.328),(.349,.612,.075),"trim",.021,n=2)
        disc((x,.769,.75),X,.298,.189,"axle",20)
        rod([(.834 if x>0 else -.834,.291,1.234),(x*.76,.337,1.456),
             (x,.462,1.397),(x,.583,1.215)],.024,"rubber",8)
        rod([(x,.221,.727),(x,y*.743,.514),(x,y,.261)],.033,"axle",8)
        rod([(x-.028,.264,.718),(x-.031,y*.714,.481),(x-.021,y,.261)],.018,"trim",8)
        part("opener")
        # Double disk opener and press wheel. Separate discs per row.
        for s in SIGNS:
            disc((x+s*.035,y,.226),Vector((s,-.084,-.092)),.018,.214,"steel" if s>0 else "axle",20)
            disc((x+s*.052,y,.227),X,.024,.067,"black",12)
        part("press")
        cylinder((x,y,.303),(x,y+.353,.168),.028,"paint",10)
        disc((x,y+.375,.154),X,.103,.154,"rubber",24)
        for s in SIGNS:
            disc((x+s*.055,y+.378,.154),X,.014,.083,"rim",14)
    part("frame")
    for s in SIGNS:
        x=s*(width*.478)
        rod([(x,.16,1),(x,.293,1.25),(x,.418,1.786)],.034,"steel")
        box((x,.449,1.751),(.174,.063,.147),"red",.024)


def drone():
    # Four arms, paired disks. The rotor centres, not the blade tips,
    # define the maximum diagonal station spacing of 2.270 m.
    # In this display pose, the two orthogonal blades at each station
    # have equal X/Y half spans. Solve the station rectangle from the
    # extended 3.295 x 2.870 m envelope without stretching the rotors.
    difference = (3.295 - 2.870) / 2
    boom_x = (math.sqrt(2 * 1.135**2 - difference**2) + difference) / 2
    boom_y = boom_x - difference
    profile = (.74, .081, .018)
    blade, _ = block(profile, .008, 2)
    angle = rot(y=.015, z=.14)
    offset = (3.295/2 - boom_x - max((angle @ Vector(v)).x for v in blade)) / (angle @ X).x
    assert abs(math.hypot(boom_x, boom_y)*2 - 2.270) < 1e-6
    part("frame")
    box((0,0,.551),(.579,.619,.171),"black",.076,n=5)
    box((0,.054,.693),(.535,.585,.155),"paint",.077,n=5)
    for s in SIGNS:
        box((s*.258,-.018,.612),(.064,.504,.138),"axle",.021)
        for i in range(9):
            box((s*.295,-.178+i*.037,.624),(.013,.016,.071),"black")
    part("tank")
    box((0,.048,.378),(.514,.621,.375),"shell",.109,n=6)
    box((0,.114,.262),(.411,.501,.222),"shell",.087,n=6)
    for i in range(6):
        box((0,-.26,.287+i*.033),(.081 if i%2 else .127,.016,.009),"steel")
    disc((0,.331,.45),Y,.176,.137,"shell",36)
    disc((0,.424,.45),Y,.052,.116,"trim",32)
    part("sensor")
    box((0,-.353,.605),(.331,.15,.149),"axle",.062,n=4)
    box((0,-.422,.61),(.293,.05,.094),"black",.024)
    for x in (-.096,0,.096):
        disc((x,-.46,.612),Y,.046,.035,"steel")
        disc((x,-.481,.612),Y,.012,.026,"screen")
    disc((0,.185,.796),Z,.071,.152,"axle",56)
    disc((0,.185,.852),Z,.054,.136,"shell",56)
    for s in SIGNS:
        part("skids")
        x=s*.42
        rod([(x,-.513,.092),(x,-.38,.029),(x,.405,.029),(x,.529,.078)],.029,"black",18)
        for dy in SIGNS:
            cylinder((x*.477,dy*.249,.537),(x,dy*.317,.048),.024,"axle",18)
            disc((x,dy*.317,.048),Y,.101,.039,"black")
            part("arms")
            # Slight height separation keeps the adjacent pairs clear
            # in the static illustration, not a measured mounting angle.
            end=Vector((s*boom_x, dy*boom_y, .627+dy*.026))
            c=Vector((s*.186,dy*.179,.615))
            cylinder(c,end,.04,"black",28)
            for k,slot in ((.162,"steel"),(.226,"trim"),(.847,"axle")):
                p=c.lerp(end,k)
                disc(p,end-c,.045,.054,slot,24)
            disc(end,Z,.16,.08,"axle")
            for i in SIGNS:
                disc(end+Z*(i*.089),Z,.027,.077,"trim")
                disc(end+Z*(i*.121),Z,.052,.069,"black")
                part("rotor")
                a=(.14 if i>0 else .14+PI/2)*s*dy
                mid=end+Z*(i*.145)
                disc(mid,Z,.064,.055,"steel",28)
                for blade in SIGNS:
                    r=rot(y=blade*.015,z=a)
                    box(mid+r@Vector((blade*offset,0,0)),profile,"black",.008,r,n=2)
                    box(mid+r@Vector((blade*(offset+.33),0,0)),(.043,.078,.02),"trim",.006,r,n=1)
                part("arms")
            part("skids")
        part("spray")
        x=s*.786
        rod([(s*.215,.231,.436),(s*.399,.537,.39),(x,.686,.346)],.024,"axle",14)
        rod([(s*.143,.307,.326),(s*.357,.61,.357),(x,.723,.319)],.011,"rubber",10)
        cylinder((x,.699,.36),(x,.699,.241),.048,"black",28)
        disc((x,.699,.278),Z,.048,.049,"trim",28)
        disc((x,.699,.212),Z,.025,.083,"axle",36)


def terminal():
    # Reference component sizes are independent of the display stand.
    # In the front view the panel is centred at X=.0875, Z=.214.
    part("mount")
    disc((.0875,.02,.012),Z,.024,.059,"black",52)
    disc((.0875,.026,.076),Z,.113,.019,"axle",36)
    cylinder((.0875,.026,.117),(.0875,.036,.193),.024,"steel",32)
    disc((.0875,.032,.18),X,.104,.021,"black",42)
    for s in SIGNS:
        disc((.0875+s*.052,.032,.18),X,.006,.015,"trim",28)
    part("display")
    pivot=Vector((.0875,.0,.214))
    tilt=rot(x=-.14)
    def screen(x,z,depth):
        return pivot+tilt@Vector((x,-depth,z))
    # Outside shell including the flush screen. Sharp corners are bevelled
    # inside the 275 x 180 x 40 mm reference box.
    box(screen(0,0,-.0002),(.275,.0396,.180),"black",.013,tilt,6)
    # A 10.1 inch diagonal at 1280:800, using the pixel aspect to illustrate
    # the active area. Recessed glass and markings are not additional depth.
    pixel=10.1*.0254 / math.hypot(1280,800)
    box(screen(0,0,.0192),(pixel*1280,.0016,pixel*800),"screen",.0007,tilt,3)
    part("guidance")
    for i in range(7):
        box(screen(.024*i-.072,0,.02025),(.012,.00018,.132),"paint",0,tilt)
    for x in (-.048,.048):
        box(screen(x,0,.0205),(.0018,.00025,.119),"track",0,tilt)
    box(screen(0,0,.0205),(.002,.00025,.119),"trim",0,tilt)
    for s in SIGNS:
        box(screen(s*.007,-.035,.021),(.005,.0005,.024),"shell",0,tilt@rot(y=-s*.6))
    box(screen(0,.056,.0207),(.082,.0004,.015),"axle",0,tilt)
    for i in range(11):
        box(screen((i-5)*.006,.056,.0211),(.004,.0004,.006),"trim" if i==5 else "track",0,tilt)
    for i in range(4):
        box(screen(.096,.041-i*.024,.0206),(.015,.0005,.014),"steel",0,tilt)
        box(screen(.096,.041-i*.024,.021),(.009,.0003,.002),"light",0,tilt)
    part("mount")
    disc((-.144,0,.008),Z,.016,.055,"black",52)
    disc((-.144,0,.156),Z,.288,.011,"steel",32)
    disc((-.144,0,.295),Z,.028,.025,"black")
    part("receiver")
    disc((-.144,0,.321),Z,.024,.08,"paint",64)
    disc((-.144,0,.336),Z,.006,.081,"trim",64)
    cylinder((-.144,0,.339),(-.144,0,.3685),.080,"shell",64,.063)
    disc((-.144,0,.371),Z,.005,.063,"shell",64)
    for i in range(4):
        box((-.159+i*.01,-.079,.321),(.006,.003,.004),"track",.0009)
    part("cable")
    rod([(-.122,.015,.31),(-.116,.03,.254),(-.136,.032,.083),
         (-.107,.04,.031),(-.014,.042,.028),(.069,.051,.074),(.052,.028,.14)],.005,"rubber",12)


def rover_tire(x,y,side):
    # The bounding box includes tread and hub. Correct the tyre itself,
    # not the axle stations or the mounting points of the sensors.
    verts=INDEX[ACTIVE][0]
    start=len(verts)
    tire((0,0,0),.168,.111,side,lugs=20,bolts=6)
    lo,hi=[Vector([fn(v[i] for v in verts[start:]) for i in range(3)]) for fn in (min,max)]
    scale=Matrix.Diagonal(Vector([d/(hi[i]-lo[i]) for i,d in enumerate((.132,.336,.336))]))
    mid=(lo+hi)*.5
    offset=Vector((x,y,.168))
    for j in range(start,len(verts)):
        verts[j]=tuple(offset+scale@(Vector(verts[j])-mid))


def rover():
    # Husky A300 Observer reference, with an illustrative sensor payload.
    part("frame")
    box((0,0,.238),(.434,.836,.216),"axle",.043,n=5)
    box((0,0,.343),(.497,.858,.077),"paint",.031,n=5)
    box((0,0,.388),(.446,.766,.022),"shell",.008)
    for s in SIGNS:
        box((s*.233,0,.358),(.035,.836,.046),"trim",.012)
        box((0,s*.465,.258),(.449,.060,.069),"black",.021)
        for x in (-.155,.155):
            cylinder((x,s*.391,.227),(x,s*.457,.259),.022,"steel",20)
            box((x,s*.435,.329),(.078,.021,.036),"red" if s>0 else "lamp",.006)
        for j in range(10):
            box((s*.174,-.306+j*.068,.4),(.032,.024,.005),"black",.002,n=2)
    for dy in SIGNS:
        part("rear" if dy==1 else "front")
        y=dy*.256
        disc((0,y,.168),X,.566,.038,"axle")
        for s in SIGNS:
            rover_tire(s*.283,y,s)
            cylinder((s*.202,y,.16),(s*.202,dy*.122,.279),.018,"steel")
            cylinder((s*.202,y,.162),(s*.202,dy*.191,.225),.022,"trim")
    part("sensor")
    box((0,-.408,.401),(.314,.075,.081),"black",.022,n=5)
    for x in [-.111,.111]:
        disc((x,-.443,.401),Y,.033,.03,"light",40)
        disc((x,-.463,.401),Y,.014,.022,"screen",40)
    disc((0,-.452,.401),Y,.029,.031,"steel",36)
    disc((0,-.47,.401),Y,.012,.021,"screen",36)
    disc((0,-.232,.465),Z,.133,.072,"axle",44)
    disc((0,-.232,.54),Z,.074,.078,"screen",48)
    disc((0,-.232,.59),Z,.039,.078,"shell",48)
    part("mast")
    disc((0,.168,.674),Z,.55,.026,"steel",32)
    disc((0,.168,.424),Z,.051,.077,"black",32)
    for z in (.55,.82,.923):
        disc((0,.168,z),Z,.024,.032,"axle")
    box((0,.168,.974),(.251,.123,.079),"shell",.022,n=5)
    for s in SIGNS:
        disc((s*.088,.114,.974),Y,.048,.029,"black")
        disc((s*.088,.083,.974),Y,.026,.021,"screen")
        disc((s*.154,.311,.58),Z,.343,.006,"black")
        disc((s*.154,.311,.431),Z,.052,.019,"axle")
        rod([(s*.102,.16,.4),(s*.102,.16,.462),(s*.026,.168,.532)],.011,"steel")
    disc((0,.168,1.031),Z,.043,.053,"black")
    disc((0,.168,1.062),Z,.024,.059,"trim")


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
        mesh.update()
        obj = bpy.data.objects.new(key, mesh)
        bpy.context.collection.objects.link(obj)
        result.append(obj)
    return result


def bounds(objects):
    corners = [o.matrix_world @ Vector(v) for o in objects for v in o.bound_box]
    return (Vector([op(v[i] for v in corners) for i in range(3)]) for op in (min,max))


def fit(objects, target):
    bpy.context.view_layer.update()
    lo,hi = bounds(objects)
    extent, center = hi-lo,(hi+lo)*.5
    center.z = lo.z
    stretch = Vector([target[i]/extent[i] if target[i] else 1. for i in range(3)])
    trans = Matrix.Diagonal((*stretch,1)) @ Matrix.Translation(-center)
    for obj in objects:
        # Keep circular profiles circular when fitting two different
        # external dimensions. The axle station stays at the same point.
        matrix = trans
        if obj.name in ('front','rear','tracks','reel') and (target[1] or target[2]):
            y = (max(v[1] for v in obj.bound_box)+min(v[1] for v in obj.bound_box))*.5
            matrix = (trans @ Matrix.Translation(Y*y) @
                      Matrix.Diagonal((1,stretch.z/stretch.y,1,1)) @ Matrix.Translation(-Y*y))
        obj.data.transform(matrix)
        obj.data.update()
    bpy.context.view_layer.update()
    lo,hi = bounds(objects)
    print("extents", tuple(round(v, 5) for v in hi-lo), "scale", tuple(round(v,4) for v in stretch), flush=True)
    return hi-lo


def studio(scene, extent, path):
    # Soft industrial studio. Glass uses its actual alpha in both the PNG
    # poster and the live GLB. This render has no baked-in background.
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = args.samples
    scene.cycles.max_bounces = 4
    scene.cycles.use_denoising = False
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = args.width, int(args.width*.69)
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filepath = str(path)
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    world = bpy.data.worlds.new('Studio')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes.get('Background').inputs['Color'].default_value = (.72,.78,.83,1)
    world.node_tree.nodes.get('Background').inputs['Strength'].default_value = .82
    size = max(extent)
    pivot = Vector((0,0,extent.z*.49))
    for name, xyz, energy, area, tint in [
        ('softbox', (1,-1.1,1.7), 84, 1.16, (1,.96,.85)),
        ('skylight',(-1,-.1,.65), 38, .9, (.79,.91,1)),
        ('back',(.62,1,.87), 58, .74, (.98,1,.97)),
    ]:
        lamp = bpy.data.lights.new(name, 'AREA')
        lamp.energy = energy * size ** 2
        lamp.color = tint
        lamp.size = size*area
        obj=bpy.data.objects.new(name, lamp)
        scene.collection.objects.link(obj)
        obj.location = pivot + Vector(xyz)*size
        obj.rotation_euler = (pivot-obj.location).to_track_quat('-Z','Y').to_euler()
    bpy.ops.object.camera_add(location=pivot + Vector((1.1,-1.12,.485))*size*2.75)
    cam = bpy.context.object
    if path.stem == 'b3':
        cam.location = pivot + Vector((.681,1.29,.753))*size*2.75
    if path.stem == 'd1':
        cam.location = pivot + Vector((.612,-1.35,.871))*size*2.75
    cam.rotation_euler = (pivot-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.type = 'ORTHO'
    cam.data.clip_end = max(100, size*12)
    cam.data.ortho_scale = size*1.4
    scene.camera = cam
    bpy.context.view_layer.update()
    verts=[cam.matrix_world.inverted() @ v.co for o in scene.objects if o.type=='MESH' for v in o.data.vertices]
    corner = [[op(v[i] for v in verts) for i in range(2)] for op in (min,max)]
    cam.data.ortho_scale = 1.14*max(corner[1][0]-corner[0][0], (corner[1][1]-corner[0][1])/.69)
    cam.location += cam.matrix_world.to_3x3() @ Vector(((corner[0][0]+corner[1][0])/2,
                                                         (corner[0][1]+corner[1][1])/2,0))
    bpy.ops.render.render(write_still=True)


MODELS = {
    'd1': (drone, ("e7e8df","e9eeeb","f5a12c"), (0,0,.9)),
    'd2': (terminal, ("236552","245447","e9ac32"), (0,0,0)),
    'd3': (rover, ("31755b","d4d9d5","ebac3a"), (0,0,0)),
    'b1': (drill, ("b9382a","e2dcd0","f5c451"), (0,0,0)),
    'b3': (planter, ("237253","f7c438","f4bd31"), (0,0,0)),
    'c1': (lambda: combine(tracked=True), ("ea612b","eeeeea","f1bf40"), (2.42,5.19,2.8)),
    'c2': (grain_combine, ("35703c","efb221","f7c13b"), (0,0,0)),
    'c3': (combine, ("d64025","e8e4d5","f3b738"), (3.08,6.8,3.44)),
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
           ("265daf","d5dfd8","e9bb55"), (2.73,0,3.2)),
    # Weichai Power 5RP table. The separate group catalogue gives 2.730 m.
    'b2': (lambda: tractor(wheelbase=2.74, length=5.4, rear_radius=.933, front_radius=.712, style=1),
           ("2964aa","e0dfcf","ecb44b"), (2.3,0,3.2)),
}


def build(key, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    INDEX.clear()
    MATERIALS.clear()
    builder, colors, target = MODELS[key]
    palette(*colors)
    part('frame')
    builder()
    objects = create_meshes()
    lengths = {'a1': 5.43, 'a2': 5.58, 'a3': 5.71, 'b2': 5.4}
    if key in lengths or key == "c2":
        # Seat both tread patterns on the plane without deforming the wheels.
        for o in objects:
            if o.name in ('front', 'rear'):
                o.data.transform(Matrix.Translation(-Z * min(v.co.z for v in o.data.vertices)))
                o.data.update()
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
        obj["assembly"] = obj.name
    print("MESH",key,"triangles",count,"objects",len(objects),flush=True)
    if not args.poster_only:
        bpy.ops.export_scene.gltf(filepath=str(out/(key+'.glb')), export_format='GLB',
                                  export_extras=True, export_yup=True, export_animations=False,
                                  export_texcoords=False, export_tangents=False, export_normals=True)
    if args.render or args.poster_only:
        studio(scene,extent,out/(key+'.png'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, default=ROOT / 'tmp' / 'hall')
    parser.add_argument('--models', nargs='+', choices=list(MODELS), default=list(MODELS))
    parser.add_argument('--render', action='store_true')
    parser.add_argument('--poster-only', action='store_true')
    parser.add_argument('--samples', type=int, default=12)
    parser.add_argument('--width', type=int, default=800)
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    args.out.mkdir(parents=True, exist_ok=True)
    for name in args.models:
        build(name, args.out.resolve())
