"""Large combine with draper header, feeder and axial rotor."""
from mathutils import Vector

from hall_cabin import cab, projector
from hall_geometry import (SIGNS, TAU, X, Y, Z, bolt, box, cos, cylinder,
                           disc, lettering, part, plate, ring, rod, rot, sin,
                           skin, tubing)
from hall_vehicle import tire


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


def cutter_bar(y, cutting):
    """Illustrate the twin-point sections of a four-inch cutting system.

    Keep the nominal envelope set by the header. Fingers, bolt seats and
    hold-downs are illustrative and not a service or part-count diagram.
    """
    part('knife')
    pitch = .0254 * 4
    stations = round(cutting / pitch)
    assert abs(stations * pitch - cutting) < 1e-6
    box((0, y-.693, .417), (cutting, .115, .042), 'satin', .009)
    box((0, y-.736, .439), (cutting, .069, .012), 'steel', .003, n=1)

    def point(x, reach, height):
        return x, y-reach, .448 - (reach-.748)*.14 + height

    def finger(x, profile, finish):
        # Cast shoe below the section, a clearance slot and a tapered nose.
        # The slots are modelled through the solid so they work from behind.
        rows = []
        for reach, width, lo, hi in profile:
            rows.append([point(x+dx, reach, z) for dx, z in (
                (-width, lo), (width, lo), (width, hi-.002),
                (.59*width, hi), (-.59*width, hi), (-width, hi-.002))])
        skin(rows, finish, False)

    for i in range(stations):
        middle = (i+.5)*pitch - cutting/2
        box((middle, y-.744, .417), (.098, .061, .028), 'cast', .004, n=1)
        for side in SIGNS:
            x = middle + side*pitch/4
            # Ground facets slope up from the blade edge into a satin face.
            # Subpixel serrations are not used to imply a tooth specification.
            def outline(edge, z):
                return [point(x+a, reach, z) for a, reach in (
                    (-.0247, .748), (.0247, .748), (.0247-edge, .771),
                    (.0052-edge, .830), (-.0052+edge, .830), (-.0247+edge, .771))]
            skin([outline(0, -.002), outline(0, -.0008), outline(.0042, .002)], 'steel', False)
            bolt(point(x, .76, .002), Z, .0061, 'satin', 'alloy')
            # A fixed guard wraps around the end of the moving section.
            finger(x, [(.734, .019, -.041, -.018), (.771, .018, -.034, -.003),
                       (.813, .0125, -.026, -.003), (.833, .011, -.019, -.003),
                       (.838, .010, -.016, .009), (.873, .003, -.009, .002)], 'cast')
            finger(x, [(.795, .007, .004, .012), (.81, .009, .004, .017),
                       (.838, .009, .004, .013), (.858, .004, -.003, .005)], 'satin')
        if i % 2 == 0:
            # Bent hold-down clip and a fastener on its mounting heel.
            finger(middle, [(.687, .021, -.019, .003), (.708, .02, -.012, .011),
                            (.752, .015, .013, .026), (.782, .01, .003, .012)], 'axle')
            bolt(point(middle, .704, .010), Z, .010, 'steel')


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
    box((0,.517,1.99),(2.518,4.637,1.393),"axle",.165,n=6)
    box((0,2.317,2.672),(2.663,2.491,1.156),"paint",.17,n=5)
    box((0,3.442,2.128),(2.262,.437,1.672),"black",.124,n=5)
    box((0,3.619,2.315),(2.033,.133,.657),"paint",.064)
    for j in range(13):
        box((0,3.691,2.005+.051*j),(1.828,.031,.027),"axle",.012,n=2)
    for s in SIGNS:
        # Formed side shields with a folded lower hem and removable access
        # panel. The yellow accent follows the rising shoulder at the rear.
        x=s*1.304
        plate([(x,y,z) for y,z in [(-1.289,2.11),(-1.279,2.871),(-.807,3.014),
               (.556,3.051),(1.953,3.239),(3.011,3.254),(3.308,2.952),
               (3.347,2.172),(3.213,1.915),(1.906,1.768),(1.578,1.423),
               (.132,1.376),(-.212,1.86)]],X*.173,'paint',.042,4)
        def side_panel(outline, material, inset=.011, radius=.005):
            plate([(x+s*(.083+inset),y,z) for y,z in outline],X*.022,material,radius)
        side_panel([(-1.229,2.709),(-.879,2.85),(.342,2.893),
                    (2.204,3.068),(2.999,3.09),(3.242,2.925),(1.865,2.889),
                    (.327,2.732),(-.782,2.701)],'trim')
        side_panel([(-.731,2.144),(-.607,2.517),(.582,2.537),(1.882,2.71),
                    (2.287,2.709),(1.405,2.178),(.391,2.09)],'paint')
        side_panel([(.213,1.477),(.31,1.641),(1.556,1.661),(1.394,1.451)],'black')
        for y in (-.434,.62,1.682):
            h=2.171+.053*y
            box((x+s*.109,y,h),(.022,.121,.049),'axle',.009)
            box((x+s*.117,y,h),(.016,.069,.028),'satin',.005)
        box((x+s*.109,2.717,2.454),(.037,.974,.579),'mesh',.017)
        for j in range(18):
            box((x+s*.136,2.293+j*.05,2.459),(.023,.027,.523),'black',.006,rot(x=.102),2)
        def typeface(u,v,h):
            return x+s*(.112+h),1.772+s*u,2.952+.091*s*u+v
        lettering('S760',typeface,.451,.087,.004,'black')
        box((x,3.324,2.567),(.161,.146,.171),'red',.031)
        box((x,3.337,2.711),(.134,.133,.109),'amber',.028)
        for j in range(3):
            k=2.017+j*.32
            cylinder((x*.812,3.252,k),(x*.812,3.842,k),.026,'satin',10)
        rod([(x*.825,3.188,2.459),(x*.822,3.917,2.481),
             (x*.822,3.871,3.528),(x*.822,3.016,3.504)],.027,'paint')
        cylinder((x*.822,3.016,3.504),(x*.822,3.015,3.159),.027,'paint')
    for j in range(5):
        y=3.904-j*.042
        z=1.288+j*.214
        for side in SIGNS:
            disc((0,y+.042*side,z),X,.57,.026,'satin',12)
            box((side*.282,y,z),(.039,.141,.052),'paint',.008,n=2)
    for s in SIGNS:
        tubing([(s*.282,3.942,1.272),(s*.282,3.703,2.331),
                (s*.282,3.85,2.821),(s*.413,3.512,2.991)],.036,'paint',10)
    for j in range(8):
        box((0,2.154+j*.14,3.259),(1.328,.074,.056),'paint',.019)
    # Cooling chimney, slotted heat shield and bright tailpipe.
    c=Vector((-.81,1.404,3.008))
    disc(c+Z*.321,Z,.536,.161,'satin',40)
    for j in range(7):
        ring(c+Z*(.347+.038*j),.157,.009,'axle',Z,28)
    disc(c+Z*.674,Z,.213,.111,'steel',30)
    tubing([c+Z*.714,c+Z*.842,c+Y*.136+Z*.967,c+Y*.266+Z*1.021],.093,'satin',24)
    disc(c+Y*.269+Z*1.021,Y+.416*Z,.018,.082,'shadow',22)
    # Open upper tank and folded panel seams behind the cab.
    part("bin")
    box((0,.043,2.986),(2.45,2.046,.717),"paint",.093)
    for s in SIGNS:
        box((s*1.273,.023,3.427),(.067,2.162,.939),"axle",.026,rot(y=s*.154))
        box((0,.023+1.071*s,3.427),(2.637,.066,.94),"black",.026,rot(x=-s*.106))
        cylinder((s*1.344,-1.114,3.894),(s*1.344,1.16,3.894),.036,"steel")
        cylinder((-1.344,.023+s*1.137,3.894),(1.344,.023+s*1.137,3.894),.036,"steel")
    disc((0,.821,3.46),X,2.524,.084,'cast',30)
    for s in SIGNS:
        for i in range(3):
            y=-.664+i*.671
            cylinder((s*1.204,y,3.024),(s*1.339,y+.102,3.872),.032,'black')
            bolt((s*1.362,y+.102,3.852),s*X,.023)
        cylinder((s*.417,.642,3.356),(s*1.302,.937,3.866),.025,'steel')
    cab(-2.018,2.094,1.799,2.167,1.757)
    part("frame")
    box((0,-1.981,2.037),(2.886,2.138,.126),"paint",.048)
    for i in range(7):
        z=.341+.249*i
        y=-2.994+.042*i
        for j in range(4):
            box((1.584,y+(j-1.5)*.05,z),(.473,.035,.05),'satin',.006,n=2)
        for s in SIGNS:
            box((1.584+.238*s,y,z),(.045,.224,.08),'paint',.015)
            bolt((1.584+.264*s,y,z),s*X,.017,'steel')
        box((1.584,y-.102,z),(.477,.033,.047),'trim',.006)
        for j in range(8):
            box((1.584+(j-3.5)*.054,y-.096,z+.03),(.029,.043,.015),'alloy',.003,n=1)
    for x in (1.354,1.821):
        rod([(x,-3.05,.317),(x,-2.727,2.055),(x,-2.643,2.71),
             (x,-2.272,2.74),(x,-2.188,2.023)],.035,"paint")
    box((1.446,-2.507,2.029),(.812,.746,.126),"axle",.028)
    for x in (-1.251,1.231):
        for h in (2.352,2.717):
            tubing([(x,-2.848,2.084),(x,-2.848,h),(x,-2.099,h+.072),
                    (x,-1.279,h+.062),(x,-1.176,2.081)],.022,'paint')
        cylinder((x,-1.791,2.071),(x,-1.791,2.764),.027,'paint')
        projector((x,-3.032,2.012),(x*.149,-1,-.12),.078)
    tank=Vector((1.414,-1.291,2.386))
    disc(tank,Z,.527,.091,'red',24)
    for s in SIGNS:
        disc(tank+Z*s*.19,Z,.041,.102,'black',24)
    disc(tank+Z*.297,Z,.129,.043,'steel',22)
    tubing([tank+Z*.32,tank+Y*.16+Z*.312,tank+Y*.149-Z*.136],.014,'black')
    part("auger")
    cylinder((-1.22,-.413,1.681),(-1.52,-.413,3.337),.193,"paint",40)
    disc((-1.52,-.413,3.344),Z,.319,.226,"axle",40)
    cylinder((-1.52,-.413,3.415),(-1.56,6.19,3.614),.17,"paint",40)
    for y in (-.301,.937,3.196,6.06):
        q=(y+.413)/6.603
        disc((-1.52-.04*q,y,3.415+.199*q),Y,.081,.187,"axle",36)
    rod([(-1.56,6.157,3.614),(-1.56,6.36,3.55),(-1.56,6.496,3.212)],.176,"black",32)
    cylinder((-1.56,6.48,3.214),(-1.56,6.531,3.088),.178,"black",32,.211)
    for j in range(4):
        disc((-1.56,6.418+j*.032,3.405-j*.082),Y-2.56*Z,.024,.188,'seal',28)
    cylinder((-1.237,.181,2.743),(-1.521,1.103,3.307),.052,'satin')
    tubing([(-1.161,-.262,1.719),(-1.428,-.17,2.45),
            (-1.471,-.187,3.262),(-1.47,.343,3.361)],.025,'black')
    threshing_unit()
    part("feeder")
    box((0,-3.103,1.044),(1.397,1.727,.549),"paint",.044,rot(x=.289))
    for side in SIGNS:
        x=.609*side
        cylinder((x,-2.233,.89),(x,-4.164,.502),.083,"axle",24)
        cylinder((x,-3.482,.638),(x,-4.166,.501),.057,"light",24)
        for j in range(3):
            k=side*(.491+j*.06)
            tubing([(k,-2.421,1.632),(k,-3.073,1.617),(k,-3.713,1.334),
                    (k,-3.971,.823)],.02,'seal',9)
        for j in range(4):
            # The width callout follows the feeder walls. Put the fasteners
            # through the top cover, inside that envelope.
            dy=-.38+j*.327
            z=1.044+(.549*.5+dy*sin(.289))/cos(.289)
            bolt((side*.612,-3.103+dy,z),rot(x=.289)@Z,.022,'satin')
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
        plate([(x,y+u,h) for u,h in [(-.794,.37),(-.762,.741),(-.392,1.013),
              (.374,1.127),(.698,1.257),(.756,.589),(.496,.309),(-.424,.263)]],
              X*.109,'paint',.033)
        for i in range(6):
            bolt((x+s*.056,y-.482+i*.213,.658+i*.047),s*X,.019,'steel')
        for i in range(8):
            u=s*(1.133+i*.528)
            box((u,y+.572,.827),(.041,.053,.718),'paint',.011,n=2)
            bolt((u,y+.54,1.124),-Y,.019,'satin')
        cylinder((x-s*.052,y+.453,.743),(x-s*.052,y-.089,1.419),.039,'alloy')
        cylinder((x-s*.052,y+.453,.743),(x-s*.052,y+.176,1.084),.061,'cast')
        cylinder((x,y-.467,.683),(x,y-1.432,.284),.153,"trim",16,.025)
        rod([(x,y+.559,.947),(x,y-.049,1.611),(x,y-.493,1.376)],.061,"paint")
    disc((0,y+.174,.774),X,1.551,.264,"steel",40)
    for i in range(11):
        ring((-.70+.14*i,y+.174,.774),.263,.016,"black",X,32)
    cutter_bar(y, cutting)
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
                disc((x,ry,rz),X,.137,.126,'satin',24)
            disc((x,yy,zz),X,.083,.054,'satin',12)
        for i in range(106):
            x=(i/105-.5)*(cutting-.092)
            cylinder((x,yy,zz),(x,yy-.043,zz-.179),.009,"black",8)
