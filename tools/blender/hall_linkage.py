"""Tractor lift linkage in metres in the coordinate system of build_hall.

The approved vehicle length is measured to the outsides of the quick hooks.
The reference for the 6M assembly is OMAL249104, three-point hitch and PTO.
Hydraulic routings, small castings and fittings are illustrative.
"""

from mathutils import Vector

from hall_geometry import (component, SIGNS, TAU, X, Y, Z, bolt, box, cos, cylinder, disc, part,
                           plate, ring, rot, sin, skin, spin, tubing)


def rear_linkage(rear, kind):
    part('hitch')
    paint = 'paint' if kind == 'a2' else 'cast'
    accent = 'paint' if kind == 'a2' else 'satin'

    def pos(x, y, z):
        return Vector((x, rear+y, z))

    def pin(point, side, length=.128, radius=.032):
        disc(point, X, length, radius, 'steel', 18)
        end = point + X*(side*length*.49)
        disc(end, X, .012, radius*1.22, 'satin', 20)
        bolt(end+X*(side*.008), side*X, radius*.69, 'alloy', None)

    def ram(a, b, width, color, ratio=.57):
        axis = (b-a).normalized()
        cylinder(a, b, width*.618, 'light', 18)
        cylinder(a, a.lerp(b, ratio), width, color, 20)
        for t, m in ((.089, color), (ratio-.024, 'satin'), (ratio+.009, color)):
            disc(a.lerp(b,t), axis, width*.452, width*1.102, m, 18)

    # The central housing, flanged rear PTO, shaft cover and folded guard.
    component('rear_axle')
    box(pos(0,.354,.973), (.631,.518,.689), paint, .082, n=4)
    box(pos(0,.594,.815), (.543,.196,.455), paint, .048, n=4)
    component('pto')
    box(pos(0,.68,.806), (.413,.065,.311), accent, .034)
    # Turned shoulders, retaining ring and a ribbed cap. Keep the shaft
    # covered. No assumed number of splines or speed rating for this guard.
    center = pos(0,.712,.806)
    spin(center, [(-.008,.052),(-.008,.114),(.002,.119),(.016,.119),
                  (.021,.114),(.021,.102),(.035,.092),(.035,.055)], paint, 48, Y)
    spin(center, [(.026,.051),(.026,.089),(.035,.089),(.042,.083),
                  (.043,.076),(.041,.074),(.041,.062),(.045,.057)], 'steel', 48, Y)
    ring(center+Y*.043,.071,.003,'seal',Y)
    spin(center, [(.029,.04),(.031,.061),(.048,.061),(.055,.054),
                  (.055,.045),(.051,.041)], 'darkChrome', 40, Y)
    spin(center, [(.041,.03),(.042,.047),(.061,.05),(.07,.05),
                  (.074,.044),(.139,.041),(.145,.037),(.145,.026),
                  (.141,.021),(.141,.002)], 'vinyl', 48, Y)
    disc(center+Y*.136,Y,.009,.023,'vinyl',32)
    ring(center+Y*.067,.049,.0035,'black',Y,40)
    for j in range(18):
        a = TAU*j/18
        radial = Vector((cos(a),0,sin(a)))
        cylinder(center+Y*.076+radial*.044, center+Y*.134+radial*.041,
                 .0026, 'vinyl', 7)
    for j in range(8):
        a = TAU*(j+.5)/8
        bolt(center+Vector((.137*cos(a),.001,.137*sin(a))),Y,.012,'alloy','steel')
    for s in SIGNS:
        component('pto')
        x = .216*s
        plate([pos(x,y,z) for y,z in [(.644,.504),(.714,.508),(.875,.767),(.927,.969),
              (.884,1.016),(.652,1.008)]], X*.021, paint, .008)
        for z in (.56,.718,.951):
            bolt(pos(s*.23,.692,z),s*X,.017,'satin')
        component()
        # Two clevis plates on either side of the top-link anchor.
        plate([pos(.065*s,y,z) for y,z in [(.486,1.),(.739,1.019),(.79,1.224),
              (.732,1.318),(.491,1.392)]],X*.039,paint,.012)
        for j in range(3):
            disc(pos(.087*s,.676,1.079+j*.097),X,.013,.03,'satin',18)
        for j in range(3):
            bolt(pos(s*.256,.597,.669+.143*j),Y,.017,'steel')
    component('pto')
    box(pos(0,.793,1.012),(.492,.302,.028),paint,.01)
    box(pos(0,.918,1),(.492,.033,.052),paint,.011)
    for s in SIGNS:
        box(pos(s*.121,.791,1.025),(.038,.198,.011),accent,.005)
        bolt(pos(s*.214,.918,1.025),Z,.012,'steel')
    component()
    # Centre drawbar with hitch pin, a stop on each side and a pull ring.
    box(pos(0,.618,.524),(.407,.262,.114),paint,.027)
    box(pos(0,.847,.473),(.134,.54,.062),accent,.013)
    box(pos(0,1.04,.556),(.125,.216,.033),paint,.011)
    disc(pos(0,1.068,.515),Z,.212,.024,'satin',16)
    ring(pos(0,1.068,.647),.037,.007,'alloy',Y,40)

    component('hydraulic_lift')
    # Quick-coupler panel and countershaft. The upper link parks vertically.
    box(pos(0,.416,1.519),(.594,.247,.317),'axle',.031)
    box(pos(0,.572,1.493),(.527,.136,.283),paint,.025)
    disc(pos(0,.335,1.412),X,.851,.09,paint,32)
    component()
    a, b = pos(0,.684,1.246), pos(0,.471,1.87)
    ram(a,b,.059,paint,.72)
    pin(a,1,.222,.038)
    ring(b,.057,.026,paint,n=22)
    ring(b,.036,.012,'satin',n=22)
    tubing([a+X*.036,b.lerp(a,.51)+X*.094,b.lerp(a,.283)+X*.058],.009,'black',8)
    for s in SIGNS:
        component('hydraulic_lift')
        for j in range(2):
            for k in range(2):
                x, z = s*(.146+.088*j),1.457+.098*k
                q = pos(x,.662,z)
                disc(q,Y,.118,.042,'steel',12)
                disc(q+Y*.051,Y,.042,.035,'satin',18)
                disc(q+Y*.076,Y,.015,.031,('blue','red')[k] if not j else 'black',16)
                disc(q+Y*.086,Y,.008,.017,'satin',12)
                tubing([q-Y*.068,pos(x*1.18,.539,1.674+.038*k),
                        pos(x*1.216,.391,1.701+.038*k),pos(x*.916,.269,1.496)],.012,'seal',8,2)
        component()
        # Arms sweep outwards to leave room for the drawbar. Each cheek is
        # an extruded forging with its own lock pin and wear surfaces.
        def point(y,z):
            return pos(s*(.298+.21*max(y-.193,0)),y,z)
        u = .032*s
        skin([[point(y,z+dz)+X*dx for dx,dz in [(-u,.041),(-u*.83,.052),(u*.83,.052),
              (u,.041),(u,-.041),(u*.83,-.052),(-u*.83,-.052),(-u,-.041)]]
              for y,z in ((.156,.726),(.217,.703),(.661,.565),(.767,.523),
                          (.896,.531),(1.132,.519))],paint,False)
        lower = point(.699,.567)
        hook = [(1.048,.581),(1.075,.632),(1.164,.625),(1.168,.547),
                (1.177,.499),(1.204,.481),(1.243,.493),(1.252,.537),
                (1.281,.548),(1.287,.516),(1.287,.488),(1.281,.455),(1.249,.419),
                (1.194,.409),(1.097,.437),(1.04,.485)]
        x=s*.508
        plate([pos(x,y,z) for y,z in hook],X*.095,paint,.008,3)
        disc(pos(x,1.208,.532),X,.074,.046,'satin',26)
        ring(pos(x+s*.035,1.208,.532),.031,.009,'light',n=20)
        disc(pos(x,1.208,.532),X,.079,.024,'shadow',20)
        bolt(pos(x+s*.045,1.114,.523),X*s,.016,'satin')
        box(pos(x,1.13,.638),(.059,.106,.031),accent,.009,rot(x=-.267))
        tubing([pos(x,1.11,.655),point(.771,.681),point(.629,.744)],.004,'alloy',6)
        component('hydraulic_lift')
        # Rockshaft, forged lifting arm and the twin adjustable lift rods.
        p = pos(.371*s,.326,1.417)
        q = pos(.384*s,.69,1.487)
        plate([pos(.366*s,y,z) for y,z in [(.236,1.364),(.244,1.482),(.653,1.549),
              (.716,1.538),(.746,1.483),(.704,1.428),(.38,1.343)]],X*.119,paint,.015)
        disc(p,X,.201,.105,paint,24)
        pin(p,s,.221,.059)
        pin(q,s,.198,.035)
        for d in SIGNS:
            cylinder(q+X*d*.078,q.lerp(lower,.167)+X*d*.025,.024,paint,12)
        ram(lower,q.lerp(lower,.139),.043,paint,.642)
        for d in SIGNS:
            box(lower+X*d*.044+Z*.042,(.023,.098,.188),accent,.009)
        pin(lower,s,.156,.032)
        ring(lower+X*(s*.092)-Z*.031,.034,.005,'alloy',n=17)
        ram(pos(.442*s,.211,.702),pos(.432*s,.56,1.483),.058,paint)
        tubing([pos(.451*s,.209,.814),pos(.492*s,.219,.986),pos(.49*s,.354,1.161),
                pos(.491*s,.492,1.231),pos(.26*s,.545,1.324)],.016,'seal',9)
        component()
        # Telescoping stabiliser and a pair of lock nuts.
        base = pos(s*.571,.104,.834)
        end = lower + X*s*.051
        ram(base,end,.034,'satin',.61)
        pin(base,s,.105,.031)
        for t in (.621,.698):
            disc(base.lerp(end,t),end-base,.033,.035,'steel',6)
