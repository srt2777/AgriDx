"""Close inspection geometry in metres for the 6M exhibit.

Machining, harness paths, brackets and connectors are illustrative. Only
the external dimensions and tyre fitment are tied to the manual. Do not
infer pinouts, tightening values or a service procedure from these shapes.
"""
from mathutils import Vector

import hall_geometry as geometry
from hall_geometry import (SIGNS, TAU, X, Y, Z, add, bolt, box, cos, cylinder,
                           disc, part, ring, rot, sin, spin, tubing)
from hall_power import power_unit


def hex_head(loc, axis, r, finish, washer):
    # Keep the six flats planar, with light-catching bevels around both lands.
    # Washer is a bored annulus. Wheel studs project through an open nut.
    if washer:
        profile = [(-.164, .59), (-.164, 1.13), (-.12, 1.19),
                   (.109, 1.19), (.16, 1.14), (.16, .59)]
        spin(loc, [(a*r, b*r) for a, b in profile], washer, 12, axis)
    stud = geometry.ACTIVE.startswith(('wheel_', 'hub_')) and finish == 'alloy' and washer
    inner = .11 if washer else -.08
    profile = [(inner, .902), (inner+.085, 1), (.737, 1), (.848, .88)]
    if stud:
        profile += [(.848, .572), (.79, .51), (inner, .51)]
    vertices = [(b*r*cos(TAU*i/6), b*r*sin(TAU*i/6), a*r)
                for a, b in profile for i in range(6)]
    faces = []
    for j in range(len(profile) - (0 if stud else 1)):
        a, b = j*6, (j+1) % len(profile)*6
        for i in range(6):
            k = (i+1) % 6
            faces.append((a+i, a+k, b+k, b+i))
    if not stud:
        faces.extend([tuple(reversed(range(6))), tuple(range(18, 24))])
    add(vertices, faces, finish, loc, Z.rotation_difference(axis).to_matrix())
    if stud:
        disc(loc+axis*r*.476, axis, r*1.39, .456*r, 'steel', 16)
        disc(loc+axis*r*1.165, axis, r*.054, .375*r, 'satin', 12)
        # One helix, no stacked painted rings. The exposed run is deliberately
        # short and carries no claim about a specific thread designation.
        screw(loc+axis*.804*r, axis, .45*r, .099*r, 3.4)


def screw(origin, axis, radius, pitch, turns):
    tangent = axis.orthogonal().normalized()
    bitangent = axis.cross(tangent)
    rows = []
    for i in range(round(turns*20) + 1):
        u = i/20
        normal = tangent*cos(TAU*u) + bitangent*sin(TAU*u)
        center = origin + axis*(pitch*u)
        rows.append([center + normal*(radius + pitch*h) + axis*(pitch*z)
                     for z, h in ((-.41, -.08), (-.08, .48), (.08, .48), (.41, -.08))])
    geometry.skin(rows, 'alloy')


def instruments(y, z):
    part('interior')
    # Raised gauge rings, index marks and centre pins. No fabricated readings.
    for dx in (-.066, .066):
        pivot = Vector((dx, y-.444, z+.803))
        for i in range(21):
            a = (-.359 + .718*i/20)*TAU
            major = i % 5 == 0
            line = Vector((sin(a), 0, cos(a)))
            cylinder(pivot + line*(.029 if major else .034), pivot + line*.038,
                     .0012 if major else .00065, 'decal', 6)
        disc(pivot+Y*.009, Y, .006, .0052, 'steel', 12)
        disc(pivot+Y*.015, Y, .003, .042, 'lens', 32)
    # Individual bellows, lift collars and thumb rockers on the armrest.
    for i in range(4):
        lever = Vector((-.475, y-.065+i*.078, z+.719))
        axis = Vector((.032, -.026, .179-.016*i)).normalized()
        for j in range(4):
            ring(lever + axis*(j*.006-.011), .021-.003*j, .0039, 'seal', axis, 14)
        disc(lever + axis*.025, axis, .012, .011, 'satin', 16)
        box((-.398, lever.y, z+.71), (.032, .054, .016), 'vinyl', .004)
        box((-.398, lever.y, z+.718), (.022, .033, .011), 'seal', .003, rot(x=.17))
        box((-.398, lever.y+.009, z+.726), (.014, .002, .001), 'decal')
    # Strain relief, wiring and clips behind the display.
    for i, finish in enumerate(('black', 'seal', 'vinyl')):
        x = -.476+.022*i
        start = Vector((x, y-.353, z+.915))
        disc(start, Z, .034, .009, 'black', 14)
        tubing([start, (x, y-.378, z+.881), (x, y-.404, z+.782),
                (x, y-.163, z+.615), (x, y-.064, z+.61)], .0048, finish, 8)
    for side in SIGNS:
        # Seat stitching follows the side bolsters and does not penetrate
        # the mechanisms under the seat.
        for j in range(16):
            p = Vector((side*.24, y-.119+.022*j, z+.575))
            cylinder(p, p+Y*.012, .0016, 'fabric', 5)


def diesel_fittings():
    """Add service-side castings, unions and the six line ends.
    Illustrative packaging inside the measured envelope, not OEM routing.
    """
    part('engine')
    # A continuous rail with six unions. The bends terminate in the same
    # cylinder-bank housings modelled in internals().
    disc((.306,-1.07,1.614), Y, 1.042, .016, 'steel', 22)
    for j in range(6):
        y = -.584 - j*.192
        center = Vector((.306,y,1.614))
        disc(center,Y,.034,.022,'satin',16)
        bolt(center+X*.019, X,.011,'stem',None)
        cylinder(center, (.354,y-.031,1.694), .0049,'light',10)
        disc(center+Z*.014, Z,.021,.010,'steel',6)
        for side in SIGNS:
            # Cast webs and a plugged boss on the side inspection covers.
            x = side*.252
            p = Vector((x,y,1.21))
            disc(p,X,.013,.028,'axle',16)
            bolt(p+X*side*.006,X*side,.012,'steel',None)
            box((side*.252,y,1.494),(.009,.018,.093),'axle',.004)
            box((side*.251,y,1.514),(.012,.106,.019),'paint',.004)
            for dz in (1.511,1.593):
                bolt((side*.257,y+.05,dz),X*side,.009,'alloy',None)
            disc((side*.224,y,1.883),Y,.03,.017,'vinyl',12)
            disc((side*.224,y,1.883),Y,.008,.0179,'ochre',12)
    for s in SIGNS:
        end = Vector((.306,-1.07+s*.52,1.614))
        disc(end, Y,.034,.022,'satin',12)
        bolt(end+Y*s*.017,Y*s,.016, 'stem',None)
    # Filter mount with a rolled rim, paint stripe and a separate drain boss.
    for z,r,h,m in ((1.332,.082,.034,'cast'), (1.3,.081,.01,'satin'),
                    (1.284,.081,.012,'paint'), (1.264,.081,.006,'paint'),
                    (1.09,.078,.009,'alloy')):
        disc((.251,-1.251,z),Z,h,r,m,32)
    # Oil-level ring and the return leg fixed to the sump.
    p = Vector((.332,-1.024,1.312))
    tubing([(.219,-.978,1.078),(.312,-1.009,1.119),p-Z*.022],.007,'steel',10)
    ring(p,.023,.0056,'rim',X,24)
    disc(p-Z*.034,Z,.027,.011,'rim',16)
    # Form the compressor scroll as a tapered sweep, with a separate
    # circular inlet, retaining ring and clamped intake hose.
    c = Vector((.304,-.819,1.454))
    loops = []
    for j in range(49):
        t = j/48
        a = -1.35+t*TAU
        radial = Y*cos(a)+Z*sin(a)
        mid = c+radial*(.063+.039*t)
        loops.append([mid+(X*cos(i*TAU/16)+radial*sin(i*TAU/16))*(.022+.024*t)
                      for i in range(16)])
    geometry.skin(loops,'satin')
    disc(c,X,.097,.076,'cast',24)
    disc(c+X*.049,X,.01,.056,'steel',24)
    ring(c+X*.053,.042,.006,'alloy',X,28)
    for i in range(8):
        a=i*TAU/8
        bolt(c+X*.055+(Y*cos(a)+Z*sin(a))*.051,X,.0056,'alloy',None)
    tubing([c+X*.041,(.378,-.819,1.454),(.378,-.615,1.454),
            (.342,-.53,1.512),(.222,-.529,1.57)],.035,'seal',16)
    for y in (-.759,-.641):
        disc((.378,y,1.454),Y,.015,.0378,'steel',20)
        box((.378,y,1.491),(.026,.014,.012),'alloy',.003,n=2)
        bolt((.391,y,1.491),X,.006,'steel',None)


def cooling_fins():
    # Actual folded ribbons between tubes, with side walls. At a grazing
    # angle their thickness and the recess behind the face remain visible.
    part('radiator')
    for i in range(28):
        mid = -.326+.0233*(i+.5)
        folds = []
        for j in range(73):
            x = mid+(.0085 if j%2 else -.0085)
            z = 1.161+j*(.522/72)
            folds.append([(x,y,z+h) for h,y in ((-.00052,-2.079),(.00052,-2.079),
                                                (.00052,-2.07),(-.00052,-2.07))])
        geometry.skin(folds,'satin',False)
    for s in SIGNS:
        for j in range(5):
            bolt((s*.363,-2.099,1.188+.12*j),-Y,.008,'alloy',None)
    disc((.23,-2.024,1.875),Z,.007,.06,'steel',32)
    for i in range(16):
        a=i*TAU/16
        p=Vector((.23,-2.024,1.872))+(X*cos(a)+Y*sin(a))*.058
        disc(p,Z,.021,.0037,'ochre',8)


def internals(rear):
    power_unit()
    # Use the exhibition paint on the cast block only, leaving the valve
    # covers, manifold, sump and machined surfaces as their own materials.
    slots = geometry.INDEX['engine'][2]
    for i, finish in enumerate(slots):
        if finish == 'axle':
            slots[i] = 'paint'
    # Reserve clearance at the windshield, beneath both side panels and
    # between the grille and radiator. Preserve both wheel stations.
    def fit(name, transform):
        coords = geometry.INDEX[name][0]
        coords[:] = [transform(*p) for p in coords]
    fit('hood', lambda x,y,z: (x, y - max(0, y+.56)*.243, z))
    fit('engine', lambda x,y,z: (x*.86, y, z))
    # Two pins along the same line as the viewer hinge, with a small
    # clearance to keep the fixed supports out of the moving shell.
    cover = geometry.INDEX['hood'][0]
    hinge_y = max(v[1] for v in cover)
    hinge_z = max(v[2] for v in cover)
    part('frame')
    for side in SIGNS:
        pin = Vector((side*.297, hinge_y+.023, hinge_z-.02))
        box(pin+Vector((0,.043,-.103)), (.068,.05,.214), 'cast', .009)
        disc(pin, X, .105,.022,'satin',24)
        bolt(pin+side*X*.051,side*X,.013,'steel')
        cylinder(pin,pin+Y*.047-Z*.035,.018,'satin',18)
    part('engine')
    # Illustrate the cylinder-bank harness and individual branches.
    for side in SIGNS:
        x = .223*side
        tubing([(x, -.429, 1.527), (x, -.451, 1.785), (x, -.508, 1.882),
                (x, -1.598, 1.882), (x, -1.686, 1.746)], .014, 'black')
        for j in range(6):
            y = -.584 - j*.192
            center = Vector((.101*side, y, 1.854))
            box(center, (.047,.036,.035), 'seal', .005)
            box(center+Z*.019, (.023,.029,.009), 'satin', .002)
            tubing([center, (x*.72, y, 1.884), (x, y+.018, 1.882)], .0065, 'vinyl', 8)
            disc((x, y-.043, 1.882), Y, .012, .017, 'satin', 12)
            bar = Vector((.235*side, y, 1.598))
            tubing([bar, (.354*side, y-.031, 1.694),
                    (.304*side, y-.044, 1.772), (.212*side, y-.059, 1.801)], .005, 'light', 8)
        # Alternating ribs along the jacket.
        for k in range(4):
            box((.242*side, -.99, 1.211+.059*k), (.028,.995,.016), 'axle', .005)
    # Starter with separate solenoid, end bells and insulated terminal.
    for q, r in [((-.301, -.684, 1.201), .075), ((-.341, -.681, 1.283), .041)]:
        c = Vector(q)
        disc(c, Y, .235, r, 'cast')
        for side in SIGNS:
            disc(c+Y*(.107*side), Y, .032, r*1.044, 'alloy')
            ring(c+Y*(.084*side), r, .003, 'seal', Y, 18)
    disc((-.348, -.811, 1.29), Y, .044, .014, 'stem', 12)
    tubing([(-.348,-.82,1.29),(-.39,-.845,1.29),(-.398,-.649,1.264),
            (-.391,-.458,1.232),(-.235,-.38,1.279)], .008, 'black')
    # Support the harness at the rear and the six branches at the block.
    for side in SIGNS:
        seat = Vector((side*.222, -.43, 1.535))
        tubing([seat, seat-Y*.073, seat-Y*.131-Z*.037], .018, 'black', 10)
        disc(seat+Z*.016,Z,.037,.024,'satin',16)
        disc((side*.223,-1.68,1.744),Z,.018,.023,'steel',16)
        cylinder((side*.223,-1.679,1.759),(side*.206,-1.65,1.671),.018,'seal',14)
        tubing([(side*.293,-.517,1.371),(side*.306,-.453,1.362),
                (side*.197,-.452,1.361),(side*.186,-.623,1.361)], .035, 'steel')
    tubing([(-.235,-.38,1.279),(-.176,-.378,1.303),(-.178,-.591,1.29)],.008,'black')
    # Keep the filter fluting, rolled seam and lower bowl tied to the
    # cylindrical wall. Its width follows the cast block under the bonnet.
    center = Vector((.292*.86,-1.251,1.22))
    for j in range(24):
        a=j*TAU/24
        p = center+Vector((.069*cos(a),.08*sin(a),-.084))
        cylinder(p, p+Z*.088, .0028, 'alloy', 8)
    cap = center-Z*.137
    disc(cap, Z, .008, .064, 'alloy')
    disc(cap-Z*.007, Z, .013, .025, 'steel', 16)
    bolt(cap-Z*.014, -Z, .012, 'satin', None)
    # Mating flanges, hose clamps and support brackets.
    for s in SIGNS:
        for j in range(6):
            y = -.584 - j*.192
            center = Vector((s*.266, y, 1.555))
            disc(center, Z, .014, .043, 'steel', 14)
            bolt((s*.263,y+.024,1.559),Z,.008,'alloy',None)
            disc((s*.23, y, 1.886),Z,.008,.015,'satin',12)
        for j in range(4):
            y = -1.51 + j*.252
            ring((s*.277,y,1.366), .052, .004, 'steel', Y, 18)
            p = (s*.331, y, 1.366)
            bolt(p,s*X,.008,'alloy',None)
        cylinder((s*.188,-.565,1.049),(s*.256,-.725,1.049),.032,'axle')
        disc((s*.219,-.637,1.068),Z,.041,.041,'cast',18)
        bolt((s*.219,-.637,1.091),Z,.014, 'steel')
    # Pump pulleys and individual drive grooves.
    for i in range(4):
        ring((0,-1.692+i*.011,1.291),.152,.0036,'satin',Y,36)
    diesel_fittings()
    cooling_fins()
    for j in range(5):
        bolt((-.25+.125*j,-2.024,1.811),Z,.009,'steel',None)
    for s in SIGNS:
        tubing([(s*.344,-2.033,1.12),(s*.362,-1.943,1.221),
                (s*.345,-1.827,1.192),(s*.231,-1.628,1.153)],.022,'seal')
    # Compress the cooling pack along its mounting axis. Keep the end
    # fittings separate from the engine, with a mating sleeve on each side.
    fit('radiator', lambda x,y,z: (x*.786, -1.78 + (y+1.78)*.55, 1.48+(z-1.48)*.768))
    part('hitch')
    # Recesses and concentric ferrules on the eight existing couplers.
    for s in SIGNS:
        for j in range(2):
            for k in range(2):
                center = Vector((s*(.146+.088*j), rear+.662, 1.457+.098*k))
                for f in (.017, .033, .051):
                    ring(center + Y*f, .041, .0026, 'satin', Y, 18)
                disc(center + Y*.091, Y, .004, .014, 'black', 16)
                ring(center + Y*.091, .015, .0025, 'steel', Y, 16)
                disc(center + Y*.093, Y, .004, .008, 'alloy', 12)
