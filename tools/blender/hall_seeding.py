"""Two 24-row exhibits with independent pitch, metering train and wheel geometry.

Use the outer wheels on B1 to set the envelope and the nominal toolbar on
B3 to place the rows. The metering hardware, fold joints and the offset
between ranks are illustrations, not replacement part specifications.
"""
from mathutils import Vector

from hall_geometry import (SIGNS, TAU, X, Y, Z, bolt, box, cos, cylinder, disc,
                           lettering, part, plate, ring, rod, rot, sin, skin, spin, tubing)
from hall_vehicle import tire


def opener_disc(centre, axis, radius):
    """Two canted discs meet at the furrow. Keep the bearing on the outer face."""
    axis = axis.normalized()
    d = radius * .034
    spin(centre, [(-d, .046), (-d, radius-.013), (-.0012, radius),
                  (.0012, radius), (d, radius-.013), (d, .095),
                  (.010, .070), (.010, .046)], 'steel', 40, axis)
    disc(centre, axis, .024, .067, 'satin', 28)
    face = centre + axis*.013
    disc(face, axis, .007, .060, 'axle', 28)
    spin(face, [(.002, .018), (.002, .039), (.007, .037),
                (.011, .029), (.018, .026), (.02, .018)], 'satin', 20, axis)
    disc(face+axis*.012, axis, .018, .019, 'cast', 20)
    bolt(face+axis*.021, axis, .012, 'steel', None)
    flange = X.rotation_difference(axis)
    for i in range(6):
        a = TAU*i/6
        stud = face + axis*.004 + flange @ Vector((0, .049*cos(a), .049*sin(a)))
        disc(stud+axis*.002, axis, .005, .0056, 'alloy', 8)


def closing_tyre(hub, width, radius):
    # A cylindrical side wall and a separate shoulder. The outer two rubber
    # faces still locate each tyre independently when measuring row spacing.
    d = width/2
    s = min(.011, d*.35)
    wall = radius - s
    disc(hub, X, width, wall, 'rubber', 40)
    spin(hub, [(-d, wall-.006), (-d, wall), (-d+.36*s, radius-.25*s),
               (-d+s, radius), (d-s, radius), (d-.36*s, radius-.25*s),
               (d, wall), (d, wall-.006)], 'lug', 40)


def wheel_dish(face, side, radius, paint):
    axis = side*X
    spin(face, [(-.002, radius-.004), (.004, radius), (.009, radius-.003),
                (.009, radius-.011), (.005, radius-.016), (.004, .036),
                (.011, .030), (.011, .020), (-.002, .020)], paint, 28, axis)
    disc(face+axis*.005, X, .014, .023, 'satin', 16)
    for j in range(4):
        a = TAU*(j+.5)/4
        p = face + Vector((side*.007, radius*.64*cos(a), radius*.64*sin(a)))
        disc(p, X, .006, .005, 'steel', 6)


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
        # Bolted drawbar joints, chain stay and a height-adjustable stand.
        plate([(s*x,y,.535) for x,y in [(.868,-.354),(1.288,-.354),
              (1.173,-.445),(.951,-.582)]],Z*.027,'paint',.004)
        for x,y in [(1.192,-.401),(.993,-.471),(.932,-.396)]:
            bolt((s*x,y,.552),Z,.017,'satin')
        for k in range(3):
            bolt((s*1.826,-.368,.523+k*.116),-Y,.013,'steel')
        for x in (.449,.899,1.342,1.785):
            box((s*x,-.343,.549),(.075,.033,.157),'paint',.009,n=2)
            for z in (.603,.497):
                bolt((s*x,-.364,z),-Y,.013,'steel')
        tubing([(s*.039,-1.303,.409),(s*.157,-1.334,.274),
                (s*.327,-1.136,.183),(s*.25,-1.069,.441)],.012,'axle')
    box((0,-1.066,.401),(.141,.608,.1),"axle",.013)
    plate([(dx,y,.462) for dx,y in [(-.103,-1.327),(.103,-1.327),
          (.223,-1.064),(-.223,-1.064)]],Z*.027,'paint',.008)
    for y in (-1.131,-1.259):
        for s in SIGNS:
            bolt((s*.08,y,.479),Z,.021,'steel')
    # Deployed jack. Keep the shoe on the same datum as the ground wheels
    # and the press wheels. Both nested tubes overlap inside the lower collar.
    box((.388,-.913,.457),(.283,.132,.118),'paint',.016)
    for x in (.341,.477):
        for s in SIGNS:
            bolt((x,-.913+s*.066,.457), Y*s, .015, 'satin')
    disc((.427,-.913,.412),Z,.425,.039,'satin')
    disc((.427,-.913,.611),Z,.029,.044,'steel')
    disc((.427,-.913,.213),Z,.031,.044,'steel')
    disc((.427,-.913,.159),Z,.288,.029,'alloy')
    disc((.427,-.913,.044),X,.092,.011,'steel',18)
    for s in SIGNS:
        box((.427+.035*s,-.913,.036),(.012,.054,.053),'steel',.005)
        bolt((.427+.044*s,-.913,.044),X*s,.013,'satin')
    plate([(.427+x,-.913+y,.010) for x,y in [(-.078,-.059),(.078,-.059),
          (.078,.059),(-.078,.059)]],Z*.02,'steel',.006)
    tubing([(.427,-.913,.606),(.427,-.913,.673),(.531,-.913,.673),
            (.531,-.913,.728)],.012,'steel')
    disc((.531,-.913,.729),Z,.079,.019,'black')
    ring((0,-1.40,.403),.09,.03,"steel",Z,64)
    part("wheel")
    for s in SIGNS:
        # Diameter 900 mm, tread and rim entirely within 4.2 m overall.
        x=s*1.976
        spin((x,0,.45),[(-.124,.422),(-.124,.439),(-.117,.445),(-.109,.445),
             (-.104,.44),(-.094,.438),(.095,.438),(.104,.44),(.109,.445),(.117,.445),
             (.124,.439),(.124,.422)],"steel",88)
        c=Vector((x,0,.45))
        for i in range(40):
            a=TAU*i/40
            for j in SIGNS:
                # Arcs follow the steel band. Both contact patches meet grade.
                u=x+j*.049
                b=a+j*.022
                d=.016
                rows=[]
                for v,t in ((-.047,b-.019),(.047,b+.019)):
                    rows.append([(u+v,r*sin(t+k),.45+r*cos(t+k)) for r,k in
                                 [(.434,-d),(.45,-d),(.45,d),(.434,d)]])
                skin(rows,'satin',False)
        # There are true 900 mm outer edges on each side of the rim.
        for j in SIGNS:
            spin(c,[(j*v,r) for v,r in [(.098,.433),(.098,.443),(.102,.45),
                 (.108,.45),(.112,.445),(.112,.433)]],'satin',80)
        for sign in SIGNS:
            ring((x+.097*sign,0,.45),.419,.012,"paint",X,64)
        disc((x,0,.45),X,.187,.083,"paint",40)
        disc((x+s*.094,0,.45),X,.042,.049,"axle",32)
        for i in range(12):
            a=TAU*i/12
            u=Y*sin(a)+Z*cos(a)
            p=Vector((x,0,.45))
            cylinder(p,p+.434*u,.017,"paint",12)
            if i%2==0:
                bolt(p+u*.067+X*s*.094,s*X,.012,'steel')
            box(p+u*.4,(.119,.052,.044),'paint',.009,rot(x=-a),2)
            bolt(p+u*.399+X*s*.06,s*X,.011,'satin')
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
        p=Vector((1.819,side*.167,.45))
        q=Vector((1.819,.039+side*.1,.7))
        cylinder(p,q,.013,"black")
        for i in range(11):
            disc(p.lerp(q,i*.1),X,.042,.008,'satin',10)
    disc((0,.039,.7),X,3.629,.02,"steel",32)
    part("hopper")
    # Separate seed and fertilizer compartments, transverse lid hinges.
    for y in (-.214,.103):
        plate([(0,y+dy,h) for dy,h in [(-.091,.818),(-.153,.914),(-.153,1.066),
              (.153,1.066),(.153,.914),(.086,.818)]],X*3.568,'paint',.013,3)
        box((0,y,1.062),(3.614,.307,.036),'paint',.008,n=2)
        disc((0,y+.14,1.093),X,3.606,.012,'satin',20)
        for side in SIGNS:
            x=side*.901
            box((x,y,1.091),(1.795,.303,.036),'trim',.013)
            for i in range(3):
                dx=x+side*(i-1)*.548
                box((dx,y,1.111),(.428,.222,.015),'trim',.006)
                disc((dx,y+.146,1.093),X,.121,.018,'steel',20)
                for j in SIGNS:
                    bolt((dx+j*.049,y+.086,1.117),Z,.01,'satin')
            for dx in (x-side*.597,x+side*.729):
                box((dx,y-.161,1.041),(.064,.029,.091),'satin',.008,n=2)
                box((dx,y-.178,1.042),(.037,.019,.067),'steel',.006,n=2)
            for i in range(4):
                offset=x+side*(i-1.5)*.436
                box((offset,y-.156,.975),(.061,.016,.153),'paint',.006)
                bolt((offset,y-.166,1.011),-Y,.012)
                bolt((offset,y-.166,.944),-Y,.012)
            tubing([(x+dx,y,h) for dx,h in [(-.071,1.115),(-.071,1.172),
                    (.071,1.172),(.071,1.115)]],.012,'black')
        for s in SIGNS:
            box((s*1.791,y,.978),(.032,.274,.161),'paint',.014)
            box((s*1.809,y,.981),(.014,.118,.062),'ochre',.006,n=2)
    for s in SIGNS:
        for j in range(3):
            box((s*(.874+j*.302),-.374,.97),(.241,.014,.029),'decal',.004,n=2)
    box((0,-.377,.966),(.593,.017,.119),'paint',.008)
    lettering('2BF-24',lambda u,v,h: (u,-.388-h,.972+v),.391,.067,.006,'decal')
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
            tube=[(x,line,.74),(x,line+.06,.652),(x,y*.682,.435),(x,y,.197)]
            tubing(tube,.019,"rubber",10,3)
            a,b=map(Vector,tube[1:3])
            for j in range(8):
                disc(a.lerp(b,.264+.068*j),b-a,.012,.022,'lug',10)
            disc(a,b-a,.039,.025,'satin',10)
        cylinder((x,-.12,.536),(x,y,.215),.022,"paint")
        a,b=Vector((x,.281,.592)),Vector((x,y,.213))
        cylinder(a,b,.013,'satin',8)
        for j in range(8):
            disc(a.lerp(b,.113+.069*j),b-a,.014,.029,'cast',10)
        part("opener")
        for s in SIGNS:
            opener_disc(Vector((x+s*.026,y,.174)), Vector((s,-.081,-.084)), .17)
        part("press")
        box((x,.821,.308),(.044,.335,.053),'paint',.008,rot(x=-.185),1)
        cylinder((x,y,.223),(x,.892,.328),.016,"axle",10)
        for s in SIGNS:
            tubing([(x,.85,.31),(x+.067*s,.937,.264),
                    (x+.067*s,1.065,.155)],.011,'satin',7,2)
        hub = Vector((x,1.065,.155))
        closing_tyre(hub, .103, .155)
        for s in SIGNS:
            wheel_dish(hub+X*(s*.0515), s, .095, 'rim')
            bolt(hub+X*(s*.066), s*X, .010, 'steel', None)


def fill_station(x, side):
    """Shouldered moulded bin, tapered sump and filtered air distributor."""
    part('hopper')
    c=Vector((x,-.147,0))
    rows=[]
    for z,rx,ry in [(.908,.219,.223),(1.02,.332,.362),(1.441,.623,.593),
                    (1.506,.677,.621),(1.555,.687,.638),(1.621,.669,.625),
                    (1.895,.663,.628),(1.949,.684,.642),(2.038,.659,.639),
                    (2.246,.597,.553),(2.344,.532,.495),(2.409,.434,.415)]:
        row=[]
        for j in range(36):
            a=j*TAU/36
            dx,dy=cos(a),sin(a)
            row.append(c+Vector((rx*abs(dx)**.661*(1 if dx>0 else -1),
                                 ry*abs(dy)**.661*(1 if dy>0 else -1),z)))
        rows.append(row)
    skin(rows,'rim')
    spin(c,[(2.351,.361),(2.404,.418),(2.445,.448),(2.488,.427),
            (2.501,.392),(2.496,.344),(2.43,.325)],'black',56,Z)
    disc(c+2.47*Z,Z,.033,.365,'axle',52)
    disc(c+2.494*Z,Z,.027,.274,'black',52)
    tubing([c+Vector((u,0,h)) for u,h in [(-.131,2.493),(-.118,2.546),
            (.118,2.546),(.13,2.493)]],.016,'black')
    for j in range(12):
        a=TAU*j/12
        box(c+Vector((cos(a)*.426,sin(a)*.426,2.463)),(.051,.061,.056),
            'black',.009,rot(z=a),2)
    # The two ends of each hold-down strap attach to the chassis.
    for d in SIGNS:
        tubing([c+Vector((d*.367,k,z)) for k,z in [(-.482,.891),(-.609,1.537),
                (-.608,2.042),(-.431,2.341),(0,2.391),(.432,2.34),
                (.608,2.019),(.609,1.537),(.457,.865)]],.024,'axle',10)
        box((x+d*.434,-.138,1.008),(.096,1.234,.14),'paint',.017)
        cylinder((x+d*.413,.464,1.51),(x+d*.587,.276,.918),.044,'paint',10)
    box((x,.476,1.762),(.492,.036,.157),'paint',.016)
    def mark(u,v,h):
        return x-u,.496+h,1.763+v
    lettering('CCS',mark,.267,.084,.006,'decal')
    box((x,.318,1.136),(.696,.293,.249),'black',.043)
    for j in range(12):
        disc((x+side*(j-5.5)*.052,.489,1.131),Y,.103,.025,'satin',12)

    fan=Vector((x,-.881,1.35))
    disc(fan,Y,.286,.322,'paint',40)
    disc(fan-Y*.144,Y,.02,.301,'mesh',40)
    for j in range(5):
        ring(fan-Y*.164,.052+j*.059,.009,'black',Y,28)
    for j in range(10):
        u=Z*sin(TAU*j/10)+X*cos(TAU*j/10)
        p=fan-Y*.167
        cylinder(p,p+u*.291,.009,'satin',6)
        bolt(p+u*.301,-Y,.014)
    disc(fan-Y*.164,Y,.082,.063,'cast',20)
    tubing([fan+X*side*.236,fan+X*side*.443,
            (x+side*.89,-.197,1.147),(side*2.111,-.151,1.133)],.092,'black',16)
    for j in range(2):
        tubing([(x+side*.291,-.875,1.391+j*.056),(side*1.68,-.971,1.184+j*.057),
                (side*1.74,-.772,1.049+j*.041),(side*1.538,-.285,.98+j*.041)],
               .019,'seal',8)


def planting_row(i,x):
    # The nominal pitch is transverse. Fore/aft stagger is schematic.
    y=1.248-(i%2)*.316
    s=1 if x>0 else -1
    order=i-12 if s>0 else 11-i
    part('meter')
    # One flexible delivery line per row from the corresponding central bin.
    x0=s*(.844+(order-5.5)*.052)
    tubing([(x0,.483,1.131),(x0,.655,1.139),(x0*.617+x*.383,.611,1.65+order*.043),
            (x*.85+x0*.15,.546,1.725+order*.035),(x,y-.038,1.491),(x,y-.037,1.122)],
           .024,'rubber',8,3)
    # The vacuum hose returns along the other side of the parallel links.
    tubing([(x+.114,-.204,1.099),(x+.148,.212,1.285),(x+.162,y-.607,1.245),
            (x+.148,y-.318,.907),(x+.125,y-.172,.727)],.039,'black',8,2)
    for h in (1.21,1.261,1.312):
        disc((x,y-.037,h),Z,.017,.038,'satin',10)
    # Mini hopper, vacuum meter housing and singulator cover.
    box((x,y-.126,.926),(.302,.411,.311),'paint',.057,n=3)
    box((x,y-.137,1.086),(.321,.431,.049),'black',.017,n=2)
    box((x,y-.172,1.114),(.26,.307,.021),'paint',.01,n=2)
    box((x,y+.087,.966),(.115,.033,.047),'trim',.006,n=1)
    p=Vector((x,y-.15,.701))
    disc(p,X,.228,.204,'black',28)
    disc(p-X*.105,X,.051,.152,'paint',24)
    disc(p+X*.124,X,.057,.158,'axle',24)
    disc(p+X*.161,X,.033,.073,'cast',18)
    for j in range(5):
        a=TAU*j/5
        bolt(p+X*.152+(Y*cos(a)+Z*sin(a))*.122,X,.012,'alloy',None)
    tubing([p,(x,y-.064,.413),(x,y,.164)],.037,'shadow',8)
    for k in SIGNS:
        dx=x+k*.098
        for h in (.649,.812):
            rod([(dx,.117,h+.121),(dx,y-.391,h-.05),(dx,y-.289,h-.032)],.033,'axle',6)
            disc((dx,y-.393,h-.05),X,.054,.046,'steel',12)
        cylinder((dx,y-.411,.832),(dx,y,.285),.033,'black',6)
        box((dx,y-.371,.691),(.073,.077,.229),'paint',.012,rot(x=.18),1)
    cylinder((x,y-.442,.593),(x,y-.641,.937),.045,'cast',12)
    cylinder((x,y-.499,.69),(x,y-.606,.881),.073,'seal',12)

    part('opener')
    for k in SIGNS:
        opener_disc(Vector((x+k*.031,y,.214)), Vector((k,-.094,-.082)), .209)
        # Gauge tyres sit outboard of the paired opener discs.
        hub=Vector((x+k*.135,y-.078,.218))
        spin(hub,[(-.051,.13),(-.051,.194),(-.042,.214),(.031,.214),(.049,.202),
                  (.051,.179),(.05,.126)],'lug',28,k*X)
        disc(hub,X,.079,.141,'axle',28)
        wheel_dish(hub+X*(k*.039), k, .126, 'satin')
        disc(hub+k*X*.054, X, .018, .042, 'cast', 24)
        bolt(hub+k*X*.081, k*X, .018, 'alloy')
        cylinder(hub+X*k*.068,(x+k*.151,y+.149,.491),.019,'cast',12)
        disc(hub+k*X*.068, X, .026, .032, 'axle', 24)

    part('press')
    # A genuine split between the closing tyres, keeping the same 103 mm
    # overall footprint. Centres are laid out symmetrically about the furrow.
    for k in SIGNS:
        cylinder((x+k*.062,y+.037,.451),(x+k*.064,y+.374,.163),.025,'paint',8)
        hub=Vector((x+k*.0355,y+.375,.154))
        closing_tyre(hub, .032, .154)
        disc(hub,X,.042,.112,'black',32)
        wheel_dish(hub+X*(k*.021), k, .083, 'rim')
        disc(hub+k*X*.034, X, .032, .031, 'cast', 24)
        bolt(hub+k*X*.05, k*X, .017, 'steel')
    disc((x,y+.375,.154),X,.146,.028,'satin',14)
    box((x,y+.153,.384),(.159,.116,.069),'axle',.012,rot(x=-.385),1)
    cylinder((x,y+.17,.38),(x,y-.095,.648),.023,'steel',10)
    box((x,y+.104,.451),(.099,.081,.043),'ochre',.009,n=1)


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
    # Quick hitch crossbar with two exposed pins.
    disc((0,-2.062,.588),X,.757,.084,'paint',22)
    for s in SIGNS:
        # Outboard tri-fold marker and breakaway disc stowed on the beam.
        x=s*(width*.482)
        for j in range(3):
            q=Vector((x-s*(2.468-j*.136),-.112+j*.121,1.311+j*.102))
            u=Vector((x-s*.069*j,-.112+j*.125,1.311+j*.102))
            cylinder(q,u,.053,'paint',8)
            for p in [u,q]:
                disc(p,Y,.159,.075,'paint',20)
                bolt(p+.092*Y,Y,.026,'steel')
        marker=Vector((x-.153*s,.126,1.521))
        disc(marker,Vector((s,.032,.09)),.019,.178,'steel',32)
        disc(marker,Y,.181,.038,'black',16)
        cylinder((x,-.116,.955),(x,-.114,1.323),.044,'axle',10)
        cylinder((x-s*.694,-.169,.939),(x-s*.511,-.138,1.315),.044,'paint',10)
        box((x,.327,1.331),(.261,.069,.169),'black',.023)
        for a in SIGNS:
            box((x+s*a*.062,.367,1.334),(.108,.034,.137),'amber' if a>0 else 'red',.012)
        for j in range(5):
            box((s*(2.544+j*.71),.347,.884),(.337,.028,.099),'trim',.006,n=1)
        # Hydraulic wing pivot and the elbow ram.
        at=Vector((s*width*.242,.008,1.121))
        disc(at,Z,.24,.099,'paint',28)
        disc(at+Z*.143,Z,.055,.076,'satin',22)
        bolt(at+Z*.169,Z,.038,'alloy')
        anchor=Vector((s*width*.176,-.321,1.204))
        end=Vector((s*width*.327,-.446,1.213))
        cylinder(anchor,end,.044,'alloy',16)
        cylinder(anchor,anchor.lerp(end,.611),.078,'paint',18)
        disc(end,Z,.141,.086,'cast',16)
        tubing([(s*1.863,.019,.822),(s*2.279,-.589,1.19),(s*2.824,-.603,1.487),
                (s*3.164,-.446,1.278),end],.023,'black',9)
        disc((s*3.166,-.212,1.083),X,5.758,.081,'black',22)
        for i in range(11):
            disc((s*(.719+i*.508),-.212,1.083),X,.031,.089,'satin',16)
        for j in range(4):
            tubing([(s*(1.046+.11*j),-.552,1.052),(s*.681,-1.466,1.089+j*.041),
                    (s*.205,-1.823,.991+j*.044),(s*(.073+j*.024),-2.104,.704)],
                   .017,'seal',9)
        box((s*.233,-1.994,.623),(.177,.178,.312),'paint',.019)
        disc((s*.249,-2.09,.574),X,.304,.056,'steel',24)
        disc((s*.386,-2.09,.574),X,.037,.081,'satin',20)
    part("wheel")
    for side in SIGNS:
        for x in (1.031,1.401,4.73,5.053):
            wing=x>4
            radius=.459 if wing else .507
            width_m=.191 if wing else .295
            tire((side*x,-.777,radius),radius,width_m,side,lugs=14,detailed=False)
            rod([(side*x,-.76,.531),(side*x,-.539,.831),(side*x,-.191,.85)],.071,"axle")
    for s in SIGNS:
        fill_station(s*.844,s)
    for i in range(24):
        planting_row(i,(i-11.5)*pitch)
