"""Family-specific engine covers. Longitudinal stations are in metres, not
uniformly scaled boxes. The radiator, drip rail and lamps share seam curves.
"""
import math
from mathutils import Vector

import hall_geometry as geometry
from hall_cabin import projector
from hall_geometry import (component, SIGNS, X, Y, Z, bolt, box, cylinder, disc, lettering, part,
                           plate, rot, skin, surface_snapshot, tubing)


# Height and half-width at the radiator lip, two crown shoulders and firewall.
# Only the proportions that are supported by drawings are dimensioned in the UI.
# The detailed stamping, grille, script positions and optics are illustrative.
NOSES = {
    'a1': ('LX2204',   2.386, 1.903, .486, 2.128, .129),
    'a2': ('6M-2104',  2.304, 2.048, .466, 2.326, .163),
    'a3': ('P2404-7V', 2.427, 2.003, .525, 2.303, .220),
    'b2': ('M2004-5RP',2.329, 1.894, .502, 2.186, .203),
}


def ribbon(profile, axis, width, color):
    """A ribbon has a turned edge so it catches light when seen obliquely."""
    v = axis * width
    skin([[a, b, Vector(b)+v, Vector(a)+v] for a, b in profile], color, False)


def check_aperture(shell, center, axis, radius, kind):
    # Sample the clear cover at the reflector and near the rim. Checking
    # only the centre misses the folded lip passing through the upper lens.
    side = axis.cross(Z).normalized()
    up = side.cross(axis)
    for i in range(48):
        angle = math.tau*i/48
        radial = side*math.cos(angle) + up*math.sin(angle)
        for span, depth in ((.5, .154), (.93, .096)):
            point = center + (radial*span + axis*depth)*radius
            for view in (-Y, axis):
                assert shell.ray_cast(point, view, .32)[0] is None, f'{kind}: bonnet obscures a lens'


def hood(kind, workshop_font=None):
    part('hood')
    label, length, peak, width, back, rake = NOSES[kind]
    nose = -length
    jd, red, cvt = kind == 'a2', kind == 'a1', kind == 'a3'
    crown = 'paint'
    side_color = 'shell' if cvt else 'paint'
    base = peak-.132
    start = nose+.048

    def crown_z(y):
        u = min(1., max(0., (y-nose)/(length-.15)))
        k = 2.85 if jd else (1.41 if red else 1.97)
        return peak + (back-peak)*(1-(1-u)**k)

    def half(y):
        return width + .028 + (.582-width-.028)*(y-nose)/(length-.06)

    # Transverse sections roll over the central spine, outer swage, catch
    # light at the drip edge, and then turn under into the black panel gap.
    stations = [(nose, .747, -.051), (nose+.011,.843,-.031),
                (nose+.049,.94,-.012), (nose+.123,.992,0)]
    stations += [(nose+(length-.103)*(i/17),1,0) for i in range(2,18)]
    stations += [(-.063,.995,-.003), (-.047,.984,-.013)]
    outline = [(0, .004), (.212,.003), (.524,-.008), (.603,-.013),
               (.649,-.021),(.71,-.024),(.812,-.034),(.906,-.052),
               (.961,-.073),(.991,-.096),(1,-.123),(.994,-.135),
               (.952,-.148),(.35,-.146)]
    rows = []
    for y,k,drop in stations:
        section = [(s*u,v) for s in SIGNS for u,v in
                   (list(reversed(outline[1:])) if s < 0 else outline)]
        rows.append([(u*half(y)*k,y,crown_z(y)+drop+v) for u,v in section])
    skin(rows, crown)
    shell = surface_snapshot()
    for s in SIGNS:
        line = [(s*.61*half(y)*k,y,crown_z(y)+drop-.009) for y,k,drop in stations[2:]]
        tubing(line,.004,'paint',6,1,.25)
        tubing([(s*.996*half(y)*k,y,crown_z(y)+drop-.132) for y,k,drop in stations[2:]],
               .0057,'seal',8,1)
    # One continuous dark radiator from left wing around to right wing.
    # As the front slopes away, the two lower corners taper towards the sump.
    def front(u,v,step=0):
        x = width*(.831 + .175*v)*u
        y = start + (1-v)*rake + (u**2*.042+u**8*.062) + step
        lower = 1.094 + u**4*.073
        z = lower + (base+.03*u**4-lower)*v
        return Vector((x,y,z))

    def edge(v):
        return nose + (.57+.203*v if jd else .625+.205*v if cvt else .452+.135*v)

    def side(s,v,a):
        end = front(s,v)
        y = end.y + (edge(v)-end.y)*a
        fraction = a**.48
        x = end.x*(1-fraction) + s*(half(y)-.019)*fraction
        # On the shallow red bonnet, the top of the grille must stay below
        # the rolled crown. A steeper return can pierce the sheet metal.
        rise = .262 - (.244 if red else .14)*v
        return Vector((x,y,end.z + a*rise))

    def loop(v):
        return ([side(-1,v,t) for t in (1,.73,.48,.23,.09,.025)] +
                [front((i-14)/14,v) for i in range(29)] +
                [side(1,v,t) for t in (.025,.09,.23,.48,.73,1)])
    masks = [loop(v) for v in (0,.04,.20,.44,.641,.84,.964,1.)]
    if geometry.FINE:
        # A lifting cover needs a folded return, not an opaque volume
        # across the fan. Keep a continuous, hollow U-shaped shell.
        for row in masks:
            inside = []
            for j, point in enumerate(row):
                offset = (row[min(j+1,len(row)-1)] - row[max(0,j-1)]).cross(Z)
                inside.append(point-offset.normalized()*.009)
            row.extend(reversed(inside))
    skin(masks, 'mesh')
    for level,r,m in ((.004,.019,'seal'),(.031,.011,'cast'),(.99,.011,'seal')):
        tubing(loop(level),r,m,8,1,.16)
    # Thin louvres across a curved opening. Each bar is a raised narrow
    # triangular section; avoid painting a raster grille on the lights.
    num = 36 if jd or cvt else 22
    for i in range(num):
        v = .059+.861*i/num
        row = loop(v)
        rows = []
        for j,p in enumerate(row):
            t = (row[min(j+1,len(row)-1)]-row[max(j-1,0)]).normalized()
            normal = t.cross(Z).normalized()
            lip = .0035 if jd or cvt else .006
            rows.append([p-Z*lip-normal*.004, p+normal*.006, p+Z*lip-normal*.004])
        skin(rows,'black' if jd else 'satin', False)
    if jd or cvt:
        for q in range(-3,4):
            u = q*.224
            tubing([front(u,v,-.008) for v in (.051,.422,.931)],.006,'black',6,1)
    if cvt:
        for j in range(25):
            u = (j-12)*.076
            tubing([front(u,v,-.012) for v in (.065,.52,.89)],.007,'darkChrome',6,1)

    for s in SIGNS:
        # Crown rail above the front mask and logo-free tapered side stripe.
        def at(y,z,x=.0):
            return Vector((s*(half(y)+x),y,z))
        def upper(y,drop=0,x=.0):
            return at(y,crown_z(y)-.14+drop,x)
        join = edge(.0)
        a = front(s, 1)
        strip = []
        for f in (0,.04,.12,.26,.48,.8,1):
            pos = side(s,.966,f)
            strip.append((pos-X*s*.01-Z*.021, upper(pos.y,-.001,-.012)))
        ribbon(strip,s*X,.008,crown)
        # Form the near-vertical sides, return behind the radiator, fold the
        # lower edge over the engine and recess the sliding inspection hatch.
        for upper_section in (True,False):
            sheets = []
            for u in (0,.012,.06,.2,.36,.48,.63,.77,.91,.984,1):
                yt = edge(1)-.018 + u*(-.055-edge(1)+.018)
                yb = join-.016 + u*(-.055-join+.016)
                ym = (yt+yb)*.5
                seam = 1.523 + .032*math.sin(u*math.pi) + u*.103
                low = 1.201+.117*u if geometry.FINE else 1.077+.072*u
                if upper_section:
                    pairs = [(yt,crown_z(yt)-.116,-.035), (yt,crown_z(yt)-.149,-.009),
                             (yt,crown_z(yt)-.195,-.007), ((yt+ym)/2, (crown_z(yt)-.142+seam)/2,-.005),
                             (ym,seam+.029,-.016),(ym,seam+.009,-.033)]
                else:
                    pairs = [(ym,seam-.004,-.031),(ym,seam-.023,-.015),
                             ((ym+yb)/2,(low+seam)/2,-.008),(yb,low+.064,-.011),
                             (yb,low+.024,-.029),(yb,low,-.088)]
                inner = -.094 if geometry.FINE else -.225
                sheets.append([at(y,z,x) for y,z,x in pairs] +
                              [at(pairs[-1][0],pairs[-1][1],inner),
                               at(pairs[0][0],pairs[0][1],inner+.003)])
            skin(sheets, side_color if upper_section else 'paint')
        # The sweep of the belt line also defines the lower boundary of the
        # radiator side opening. A small offset keeps the panels serviceable.
        line = [side(s,.005,t)-Z*.025 for t in (0,.20,.47,.85,1.)]
        line.extend([at(join+.048,1.509,-.025), at(-1.17,1.569,-.022),
                     at(-.74,1.604,-.019),at(-.067,1.622,-.021)])
        tubing(line,.022,'paint',10)
        # Painted rail, gasket and model number on the same curved surface.
        strip, surround = [], []
        accent = 'trim' if jd or cvt else 'alloy'
        for i in range(25):
            u = i/24
            y = a.y+.034+u*(-.083-a.y-.034)
            h = (min(1,u*4)*.038+.016) if jd else .032+.027*u
            h += .035*min(1.,max(0.,(u-.60)*15))
            strip.append((upper(y,-h,-.001),upper(y,-.003,-.001)))
            surround.append((upper(y,-h-.009,-.003),upper(y,.005,-.003)))
        ribbon(surround,s*X,.006,'black')
        ribbon(strip,s*X,.007,accent)
        def print_at(u,v,h):
            y = -.642+s*u
            return upper(y, -.046+v, .007+h)
        if workshop_font:
            lettering('SIJIA', print_at, .279, .051, .004, 'black')
            lettering('司稼', lambda u,v,h: upper(-.591+s*u, -.186+v, .011+h),
                      .198, .088, .004, 'paint', workshop_font)
        else:
            lettering(label, print_at, .412 if kind=='b2' else .365,.047,.004,'black')
        # Slanted, recessed air inlets in bright metal and spun-black fins.
        intake = (-1.183,-.987) if jd else (-1.263,-1.068,-.873)
        for j,y in enumerate(intake):
            ztop = crown_z(y)-.235
            zbot = 1.641 + j*.011
            offset = .126 if jd else (-.086 if red else .114)
            q = [at(y-.091, zbot),at(y+.062,zbot+.011),
                 at(y+.062+offset,ztop+.018),at(y-.091+offset,ztop)]
            plate(q,s*X*.013,'shadow',.003)
            tubing([*q,q[0]],.009,'darkChrome',8,2,.114)
            for i in range(9):
                u = (i+.45)/9
                a0, b0 = q[0].lerp(q[3],u), q[1].lerp(q[2],u)
                cylinder(a0+s*X*.009,b0+s*X*.009+Z*.011,.006,'steel' if jd and j else 'satin',6)
        if not jd:
            points = [at(-1.483,1.609),at(-1.213,1.617),at(-.879,1.647),at(-.197,1.71)]
            tubing(points,.014,'trim' if not red else 'decal',8)
        tube = [at(-.985,1.321 if geometry.FINE else 1.208),at(-.821,1.42),at(-.571,1.428),at(-.347,1.39)]
        tubing(tube,.009,'satin',8)
        box(at(-.615,1.481),(.029,.123,.076),'seal',.012,rot(x=.048))
        box(at(-.615,1.481,.021),(.018,.079,.041),'steel',.006)
        # Side cover fasteners and an inset serial plate. No invented
        # serial, certification or warning text on the plate.
        for k in range(3):
            bolt(at(-.933+.263*k,1.341 if geometry.FINE else 1.176), s*X, .013)
        box(at(-.783,1.442,.009),(.018,.085,.122),'seal',.006)
        box(at(-.783,1.476,.021),(.008,.076,.03),'ochre',.002)
        box(at(-.783,1.423,.021),(.008,.07,.056),'alloy',.002)
        for u in (1.409,1.423,1.437):
            box(at(-.783,u,.026),(.003,.056,.004),'black')
        if jd:
            def code(u,v,h):
                return upper(-1.463+s*u, -.133+v, .005+h)
            lettering('6M',code,.093,.04,.003,'trim')
        if not jd:
            # Wheel-side air extraction slots are longer on the dry-field cab.
            for j in range(4):
                y = -.972+j*.092
                tubing([at(y,1.218),at(y+.052,1.369)],.013,'black',8)
        component('headlights_front_l' if s > 0 else 'headlights_front_r')
        # Two different housings: a steep raked outer brow on the CVT and a
        # taller vertical pair on the red and blue tractors. Arc the surround
        # with the grille instead of putting a rectangular light over it.
        # The lip has a different drop on each hood. Locate both optics and
        # their lower bezels together so the rolled return clears the lenses.
        if red:
            pair = [(.744,.758,.074),(.725,.529,.061)]
            outline = [(.526,.885),(.97,.913),(.915,.398),(.704,.372),(.526,.417)]
        elif cvt:
            pair = [(.528,.774,.060),(.788,.804,.054)]
            outline = [(.181,.829),(.977,.916),(.924,.706),(.525,.638),(.303,.684)]
        elif kind == 'b2':
            pair = [(.497,.747,.067),(.781,.781,.057)]
            outline = [(.181,.865),(.983,.913),(.934,.739),(.814,.619),(.376,.595),(.234,.67)]
        else:
            pair = [(.377,.775,.075),(.741,.794,.067)]
            outline = [(.151,.892),(.995,.918),(.924,.733),(.792,.644),(.308,.62),(.182,.686)]
        drop = Z * {'a1': .039, 'a2': .046, 'a3': .018, 'b2': .036}[kind]
        points = [front(s*u,v,-.046)-drop for u,v in outline]
        # Continue the housing back to the raked grille without moving
        # the chrome lip forward. The optics sit on the forward face.
        plate([p+Y*.028 for p in points], Y*.131, 'darkChrome' if jd else 'seal')
        border = [p-Y*.043 for p in points]
        # Close the chrome surround on a straight span, away from corners.
        seam = border[0].lerp(border[1], .5)
        tubing([seam, *border[1:], border[0], seam], .009 if jd else .008,
               'alloy' if not cvt else 'ice', 12, 4, .157)
        for u,v,r in pair:
            center = front(u*s,v,-.095)-drop
            axis = Vector((s*.217,-1,-.022)).normalized()
            check_aperture(shell, center, axis, r, kind)
            projector(center, axis, r, 'ice', n=48)
        # Recessed lower lamps, plus service-fastener heads low on the grille.
        loc = front(.676*s, .174 if red else .255, -.028)
        box(loc,(.179,.089,.157),'seal',.038,rot(x=.043,y=-.028*s,z=.136*s),4)
        projector(loc-Y*.054,(s*.124,-1,-.065),.061,'lamp',False)
        component()
        for f in (.226,.585,.862):
            bolt(front(s*f,.072,-.012),-Y,.009,'steel',None)

    # Underside stays closed during a turntable orbit, but the two access
    # panels remain separate from the main colour and the rear bulkhead.
    if not workshop_font and not geometry.FINE:
        box((0,-.821,1.426),(.782,1.529,.674),'cast',.072)
    if geometry.FINE:
        part('frame')
        box((0,-.093,1.752),(.939,.091,.886),'black',.032)
        part('hood')
    else:
        box((0,-.152,1.793),(1.113,.192,.767),'black',.073)
    if not workshop_font and not geometry.FINE:
        box((0,nose+.545,1.216),(.735,.691,.268),'axle',.056)
    # No replica logo. The latch and black centre strip frame the projector pods.
    tubing([front(0,v,-.031) for v in (.029,.662,.98)],.019,'black',12)
    box(front(0,.696,-.054),(.121,.047,.127),'satin',.023,rot(x=.134))
    box(front(0,.696,-.077),(.102,.024,.109),'paint',.011,rot(x=.134))
    bolt(front(0,.696,-.096),-Y,.022,'alloy')
