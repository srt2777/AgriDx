"""Cab silhouettes, glazing and operator station in model coordinates."""
import math
from mathutils import Vector

import hall_geometry as geometry
from hall_geometry import (add, component, SIGNS, TAU, X, Y, Z, bolt, box, cos, cylinder, disc, part,
                           plate, ring, rot, sin, skin, spin, tubing)


def projector(c, axis, r, lamp='lamp', cover=True, n=24):
    """Projector bucket, silvered bowl, centre optic and a domed outer lens."""
    c, axis = Vector(c), Vector(axis).normalized()

    def turn(profile, color, sides=n):
        spin(c, [(p*r, radius*r) for p, radius in profile], color, sides, axis)

    turn([(-.86, .38), (-.78, .74), (-.48, .986), (-.02, 1), (.05, .97),
          (.06, .89), (-.54, .52), (-.74, .32)], 'black')
    if n >= 36:
        # The bonnet lights are visible in close-up. Keep the optical
        # elements inside the bowl and behind the clear cover.
        turn([(-.42, .246), (-.39, .656), (-.16, .901), (.073, .963),
              (.096, .952), (.09, .901), (.032, .868), (-.32, .256)], 'alloy')
        turn([(-.34, .282), (-.048, .471), (.014, .439), (.026, .364),
              (.012, .34), (-.096, .324)], 'darkChrome')
        turn([(-.068, .42), (.021, .412), (.028, .391), (.036, .377),
              (.024, .35), (.002, .381)], 'light')
        turn([(-.172, .018), (-.108, .344), (-.019, .352), (.057, .295),
              (.098, .227), (.128, .101), (.13, .004)], 'mirror')
        disc(c + axis*r*.119, axis, r*.041, r*.083, lamp, n)
        _reflector(c, axis, r)
    else:
        turn([(-.37, .195), (-.31, .5), (-.129, .701), (.047, .827),
              (.106, .884), (.106, .933), (.052, .94), (-.47, .69)], 'light')
        # Work lamps use the same curved optic with a simpler housing.
        turn([(-.201, .033), (-.222, .375), (-.06, .564), (.024, .542),
              (.088, .434), (.11, .282), (.13, .008)], 'mirror')
        disc(c + axis*r*.106, axis, r*.061, r*.186, lamp, n)
        turn([(-.37, .26), (-.09, .501), (.097, .54), (.12, .621),
              (.111, .706), (.06, .659), (-.23, .62)], 'alloy')
    if cover:
        turn([(.187, .005), (.181, .368), (.155, .695), (.11, .91),
              (.068, .931), (.078, .712), (.121, .368), (.13, .005)], 'lens')


def _reflector(c, axis, r):
    """Fluted reflector. Each facet catches the moving strip lights at
    a different angle. The smooth clear lens sits above the complete ring."""
    tangent = axis.cross(Z).normalized()
    up = tangent.cross(axis).normalized()
    # Axial depth, distance from centre, depth of the flutes.
    profile = [(-.146, .421, 0), (-.105, .538, .026), (-.054, .691, .036),
               (.012, .823, .024), (.056, .904, 0), (-.026, .904, 0),
               (-.211, .421, 0)]
    vertices, facets = [], []
    count = 96
    for i in range(count):
        a = TAU * i / count
        radial = tangent*cos(a) + up*sin(a)
        for depth, distance, flute in profile:
            shift = depth + flute * (0, .43, 1, .17)[i % 4]
            vertices.append(c + (radial*distance + axis*shift)*r)
        row, following = i*len(profile), (i+1) % count * len(profile)
        for j in range(len(profile)):
            k = (j+1) % len(profile)
            facets.append((row+j, following+j, following+k, row+k))
    add(vertices, facets, 'light')


def windscreen(outline, axis):
    plate(outline, axis*.006, 'glass')
    tubing([*outline, outline[0]], .018, 'seal', 10, 2, .052)


def canopy(y, z, w, d, color, kind):
    # Form a rolling perimeter and stepped seals around the drip edge.
    def perimeter(dx, dy, height):
        nodes = []
        for a, b, start in [(1,1,0), (-1,1,1), (-1,-1,2), (1,-1,3)]:
            for i in range(6):
                theta = (start + i/5)*math.pi/2
                x = a*(w+dx-.174)+.174*cos(theta)
                local_y = b*(d+dy-.147)+.147*sin(theta)
                nodes.append((x, y+local_y, z+height-.021*(x/w)**2-.013*(local_y/d)**2))
        return nodes
    for m, sections in [('seal', [(-.01, .009,-.158),(.041,.083,-.129),(.057,.096,-.082)]),
                        ('black', [(.04,.075,-.105),(.071,.109,-.088),(.075,.112,-.052)]),
                        (color, [(.04,.085,-.063),(.086,.121,-.048),(.09,.122,-.026),
                                 (.076,.114,-.008),(.054,.101,.006),(.014,.063,.013),
                                 (-.124,-.071,.018),(-.324,-.317,.02)])]:
        skin([perimeter(*section) for section in sections], m)

    box((0,y-.026,z+.011), (w*1.18,d*1.086,.034), color, .016, n=4)
    if kind in ('a2', 'a3'):
        box((0,y-.18,z+.024), (w*.975,d*.576,.01), 'seal', .004)
        box((0,y-.18,z+.030), (w*.948,d*.553,.01), color, .004)
    for s in SIGNS:
        for f in (.66, .8):
            tubing([(s*w*f,y-d*.79,z+.007), (s*w*f,y-.19,z+.02),
                    (s*w*f,y+d*.63,z+.008)], .012, color, 8)
        component('headlights_cab')
        # Recessed lighting bank attached to the black shadow line.
        count = 3 if kind == 'combine' else 2
        for j in range(count):
            x = s*(w-.04-j*.147)
            box((x, y-d-.046,z-.148), (.151,.185,.106), 'seal', .038)
            projector((x,y-d-.116+j*.008,z-.158), (s*(.247-.133*j),-1,-.184),
                      .069 if j == 0 else .058, 'ice', False, 20)
        component()
        projector((s*(w-.067),y+d+.116,z-.158),(s*.19,1,-.20),.074, 'lamp', False, 20)
        box((s*(w-.064), y+d+.024,z-.142),(.191,.197,.11),'black',.048)
        for i in range(3):
            box((s*(w+.038), y+d*.32+i*.062, z-.104), (.01,.032,.025), 'shadow', .004, n=1)
    if kind not in ('a2', 'combine'):
        c = Vector((w*.72, y+d*.52, z-.004))
        for h, length, r, m in [(.031,.066,.078,'seal'),(.074,.032,.072,'satin'),
                                 (.116,.091,.068,'amber'),(.16,.015,.061,'amber')]:
            disc(c+Z*h,Z,length,r,m,22)
        for i in range(4):
            ring(c+Z*(.092+i*.014),.068,.002,'ochre',Z,22)


def mirror(s, x, y, z, w, narrow):
    """Two-piece pin joint and an anti-vibration bracket at the A-pillar."""
    tip = x + (.327 if narrow else min(.439, w*.625))
    box((s*x,y,z-.037), (.085,.086,.198), 'satin', .018)
    tubing([(s*x,y,z),(s*(tip-.063),y-.125,z+.032),(s*tip,y-.136,z+.017),
            (s*tip,y-.136,z-.218)],.016,'black',10)
    cylinder((s*x,y,z-.098),(s*(tip-.151),y-.094,z+.022), .009, 'satin', 10)
    disc((s*(tip-.071), y-.123, z+.011), Z, .047,.034,'cast',14)
    angle = .34*s
    c = Vector((s*tip, y-.134, z-.247))
    r = rot(z=angle)
    box(c, (.182,.084,.324), 'black', .041,r,5)
    box(c + r @ Vector((0,.041,0)), (.174,.021,.31), 'seal',.01,r)
    box(c + r @ Vector((0,.052,.041)), (.15,.012,.21), 'mirror',.005,r)
    box(c + r @ Vector((0,.052,-.109)), (.15,.014,.066), 'mirror',.006,rot(x=.083,z=angle))
    box(c - r @ Vector((0,.04,-.02)), (.049,.016,.154),'satin',.007,r)
    for i in range(3):
        box(c+r@Vector((0,-.043,.05-i*.018)),(.09,.008,.006),'seal',.002,r,1)


def cab(center_y, bottom, height, width, depth, top='paint', kind='combine'):
    y, z, w, d = center_y, bottom, width*.5, depth*.5
    front, rear = y-d, y+d
    # The 6M reference is the roof panel. Do not count optional lights/beacons.
    ceiling = z+height
    top_z = ceiling-.156
    harvester = kind == 'combine'
    part('cab')
    box((0,y,z+.051),(width*.955,depth,.112),'axle',.044)
    box((0,y,z+.121),(width*.938,depth-.082,.036),'seal',.016)
    box((0,y,top_z+.016),(width-.114,depth-.01,.069),'vinyl',.031)
    canopy(y, ceiling, w, d, top, kind)
    rake = -.07 if harvester else (.111 if kind == 'a3' else .062)
    sill = z+.142
    base = z+.137 if harvester else max(1.201, z+.131)
    back_sill = sill if harvester else z+.876
    # Wide, slightly canted screens with a bulb seal on all four sides.
    windscreen([(-w+.026, front, base), (w-.026, front, base),
                (w-.049, front+rake, top_z), (-w+.049, front+rake, top_z)], Y)
    windscreen([(-w+.043, rear-.008, back_sill), (w-.043, rear-.008, back_sill),
                (w-.075, rear-.081, top_z), (-w+.075, rear-.081, top_z)], Y)
    box((0,rear-.094,back_sill-.039),(width-.047,.137,.083),'black',.026)
    if not harvester:
        for sign in SIGNS:
            x = sign*.464
            box((x,rear+.007,z+.638),(.211,.047,.238),'black',.027)
            for j in range(4):
                box((x,rear+.033,z+.583+.038*j),(.161,.013,.016),'satin',.005)
            bolt((x+sign*.079,rear+.049,z+.746),Y,.012,'steel')
        box((0,rear-.118,z+.471),(width-.194,.217,.78),'axle',.062)
        box((0,rear-.075,z+.421),(width-.22,.161,.62),top,.048)
        for j in range(8):
            box((0,rear+.012,z+.265+j*.04),(.69,.021,.014),'black',.006,n=1)
    for s in SIGNS:
        def pos(a, b, lift=0):
            return (s*(w-.043*(b-sill)/(top_z-sill)+lift), a,b)
        A, B = pos(front,sill), pos(front+rake,top_z)
        E, F = pos(rear-.018, back_sill), pos(rear-.077, top_z)
        # Door lower edge sweeps over the top of the rear tyre.
        waist = y+d*.12
        short = pos(waist-.07,back_sill)
        high = pos(waist,top_z)
        lower = [pos(front+.042,sill)]
        if not harvester:
            lower += [pos(y-.439,sill),pos(y-.372,sill+.039),pos(y-.196,back_sill-.281),
                      pos(waist-.133,back_sill-.066)]
        windscreen([*lower, short, high, pos(front+rake+.029,top_z)],s*X)
        windscreen([short, E, F, high],s*X)
        tubing([A,B],.042,'black',14)
        tubing([pos(front+.062,sill,-.061),pos(front+rake+.062,top_z,-.061)],.047,'vinyl',12)
        tubing([E,F],.071,'black',12)
        tubing([pos(rear-.081,back_sill,-.06),pos(rear-.118,top_z,-.061)],.048,'vinyl')
        tubing([short,high],.029,'black')
        tubing([pos(waist-.044,back_sill+.025,.021),pos(waist-.018,top_z,.023)],.008,'satin')
        tubing([*lower,short],.034,'black',10,3,.18)
        for j in (.19, .79):
            point = Vector(short).lerp(Vector(high), j)
            box(point,(.094,.076,.092),'black',.012)
            bolt(point+X*(.046*s),s*X,.013,'alloy',None)
        tubing([pos(front+.126,sill+.104),pos(front+.082,sill+.261,.075),
                pos(front+.129,top_z-.504,.073), pos(front+.166,top_z-.421)],.018,'black')
        for b in (sill+.232,top_z-.553):
            box(pos(front+.103,b,.022),(.091,.058,.046),'satin',.012)
        hold = back_sill+.158 if not harvester else sill+.71
        box(pos(waist-.144,hold,.013),(.028,.20,.067),'seal',.013)
        box(pos(waist-.144,hold,.043),(.039,.188,.041),'black',.018)
        disc(pos(waist-.203,hold,.067),X,.016,.016,'alloy',14)
        mirror(s, w-.037, front+rake+.044, top_z-.166, w, kind=="b2")
        # Side markers, forward and rear-facing halves plus retaining bezel.
        a = front+rake*.61
        c = Vector((s*(w+.215),a-.045,top_z-.61))
        cylinder((s*(w-.051),a+.026,c.z), c,.022,'black',12)
        box(c,(.17,.094,.11),'black',.044)
        box(c-Y*.046,(.126,.036,.084),'amber',.016)
        box(c+Y*.045,(.126,.024,.084),'red',.011)
        disc(c+X*(.077*s),X,.012,.033,'amber',24)
        for off in (.021,.036):
            cylinder((c.x+s*off,c.y-.063,c.z-.03),(c.x+s*off,c.y-.063,c.z+.03),.002,'ochre',5)
    # Motor pivot, twin arms and a blade that follows the windshield rake.
    def sweep(x,b,off):
        return (x, front+rake*(b-base)/(top_z-base)-off,b)
    low = max(base+.105,top_z-1.233)
    disc(sweep(-w*.24,top_z-.023,.02),Y,.036,.048,'seal')
    for delta in (-.02,.018):
        tubing([sweep(-w*.24+delta,top_z-.017,.05),sweep(-w*.03+delta,top_z-.39,.057),
                sweep(w*.317+delta,low+.285,.048)],.009,'black',8)
    tubing([sweep(w*.044,low,.028),sweep(w*.538,low+.726,.026)],.012,'seal')
    tubing([sweep(w*.224,low+.234,.041),sweep(w*.471,low+.612,.041)],.015,'black')
    for sign in SIGNS:
        a = Vector((sign*(w-.132),rear-.074,top_z-.082))
        b = Vector((sign*(w-.128),rear+.034,back_sill+.118))
        for c in (a,b):
            disc(c,Y,.031,.034,'black',16)
            bolt(c+Y*.019,Y,.009,'satin',None)
        cylinder(a,b,.008,'light',9)
        cylinder(a,a.lerp(b,.631),.015,'black',10)
    # Two pivot blocks and a separate rear blade along the windscreen.
    box((-.232,rear-.023,top_z-.072),(.109,.118,.092),'black',.021)
    tubing([(-.054,rear+.016,back_sill+.122),(.433,rear+.031,back_sill+.167)],.013,'seal',9)
    rod_y = rear-.018
    cylinder((-.238, rod_y, top_z-.073),(.196,rod_y+.045,back_sill+.09),.012,'seal',9)
    interior(y,z,w,d,height)
    if geometry.FINE:
        from hall_precision import instruments
        instruments(y, z)


def interior(y,z,w,d,height):
    part('interior')
    component('seat')
    # Suspension cradle and folded bellows.
    base_y = y+.086
    box((0,base_y,z+.172),(.483,.523,.085),'satin',.031)
    for j in range(5):
        box((0,base_y,z+.225+j*.031),(.432,.416,.041),'vinyl',.016,n=2)
    box((0,base_y,z+.393),(.51,.473,.086),'cast',.035)
    box((0,base_y,z+.478),(.529,.49,.139),'leather',.061,n=5)
    box((0,y+.32,z+.778),(.505,.149,.586),'leather',.069,rot(x=-.144),5)
    for j in range(5):
        col = z+.655+j*.069
        box((0,y+.215+j*.01,col),(.276,.05,.069),'fabric',.021,rot(x=-.144),3)
    for s in SIGNS:
        box((s*.186,y+.282,z+.785),(.139,.161,.524),'leather',.063,rot(x=-.144,z=s*.195),5)
        box((s*.231,y+.055,z+.511),(.08,.447,.129),'leather',.032,n=3)
        cylinder((s*.092,y+.366,z+.941),(s*.092,y+.379,z+1.16),.011,'light',8)
        box((s*.309,y+.119,z+.676),(.102,.422,.085),'vinyl',.039,n=4)
        cylinder((s*.28,y+.27,z+.44),(s*.303,y+.26,z+.665),.024,'satin')
    box((0,y+.385,z+1.155),(.337,.138,.173),'leather',.065,n=5)
    component()
    # Floor of the cab and pedal castings.
    width = w*1.67
    box((0,y-.348,z+.149),(width,.72,.038),'vinyl',.016)
    for i in range(11):
        box((0,y-.67+i*.061,z+.168),(width-.04,.013,.006),'rubber')
    for x in (-.155,.135,.222):
        cylinder((x,y-.592,z+.445),(x,y-.45,z+.211),.012,'satin',8)
        box((x,y-.448,z+.243),(.076,.136,.021),'seal',.009,rot(x=-.39))
        for i in range(3):
            box((x,y-.491+i*.034,z+.276-i*.013),(.071,.009,.009),'axle')
    component('steering_wheel')
    column = Vector((0,y-.31,z+.882))
    cylinder((0,y-.619,z+.226),column,.049,'black')
    box((0,y-.59,z+.581),(.256,.218,.53),'black',.039,rot(x=-.175))
    axis = Vector((0,.499,.889)).normalized()
    ring(column,.195,.021,'seal',axis,48)
    for i in range(3):
        a=i*TAU/3-.468
        u=X*cos(a)+axis.cross(X)*sin(a)
        cylinder(column, column+u*.19,.014,'satin',10)
    disc(column,axis,.053,.059,'black',24)
    disc(column+axis*.029,axis,.008,.024,'steel',16)
    component()
    box((0,y-.546,z+.795),(.307,.156,.167),'cast',.042,rot(x=-.21))
    box((0,y-.47,z+.809),(.253,.019,.118),'screen',.009,rot(x=-.21))
    for dx in (-.066,.066):
        disc((dx,y-.459,z+.803),Y,.017,.043,'black',24)
        ring((dx,y-.449,z+.803),.044,.003,'steel',Y,24)
        cylinder((dx,y-.434,z+.803),(dx+.014,y-.434,z+.831),.002,'decal',6)
    # Right-hand console, split levers and display.
    box((-.435,y+.081,z+.486),(.212,.57,.391),'vinyl',.059)
    box((-.435,y+.081,z+.676),(.211,.56,.061),'black',.027)
    for i, m in enumerate(('amber','black','ochre','blue')):
        c = Vector((-.475,y-.065+i*.078,z+.719))
        tip = c+Vector((.032,-.026,.147-.016*i))
        cylinder(c-Z*.032,tip,.008,'steel',8)
        box(tip,(.041,.056,.059),m,.019,n=2)
    for s in SIGNS:
        tube = Vector((s*.346,y-.198,z+.582))
        cylinder(tube,tube+Vector((0,-.063,.184)),.012,'satin',8)
        box(tube+Vector((0,-.067,.194)),(.047,.068,.084),'amber' if s==1 else 'vinyl',.022)
    tubing([(-.485,y-.139,z+.642),(-.485,y-.37,z+.786),(-.421,y-.327,z+.968)],.021,'steel')
    box((-.423,y-.326,z+.973),(.242,.046,.187),'seal',.021,rot(x=-.184,z=-.29))
    box((-.416,y-.302,z+.968),(.211,.012,.141),'screen',.005,rot(x=-.184,z=-.29))
