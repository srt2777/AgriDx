"""Crop spraying, steering and autonomous field sensing exhibits."""
import math

from mathutils import Matrix, Vector

from hall_geometry import (PI, SIGNS, TAU, X, Y, Z, block, bolt, box, cos, cylinder,
                           disc, lettering, part, plate, ring, rod, rot, sin, skin,
                           spin, tubing, vertices)
from hall_vehicle import tire


def propeller(p, axis, reach, reverse):
    # One driven hub and two folding blades, per T60 / T25P manual p.69.
    # Use the opposite diagonal for the second plan projection. This pose
    # shows both envelope dimensions, not the swept volume of a moving prop.
    part('rotor')
    disc(p,Z,.055,.069,'steel',40)
    disc(p+.029*Z,Z,.017,.055,'black',36)
    disc(p+.039*Z,Z,.009,.03,'satin',30)
    for j in range(6):
        a=j*TAU/6
        bolt(p+Z*.036+.043*(X*cos(a)+Y*sin(a)),Z,.006,'alloy',None)
    for sign in SIGNS:
        u=axis*sign
        v=Z.cross(u)*reverse
        c=p+u*.052
        disc(c,Z,.064,.021,'cast',18)
        bolt(c+Z*.029,Z,.009,'alloy',None)
        rows=[]
        # Span station, sweep, chord, twist and maximum thickness. The
        # rounded nose stays full as the trailing edge tapers and twists.
        for t,d,w,a,h in [(.034,0,.034,0,.015),(.085,0,.043,.034,.014),
                (.123,.002,.056,.162,.013),(.181,.011,.076,.275,.011),
                (.246,.021,.091,.294,.01),(.362,.026,.097,.228,.009),
                (.546,.031,.091,.171,.008),(.697,.034,.087,.144,.007),
                (.803,.041,.079,.113,.006),(.918,.053,.063,.091,.005),
                (.94,.058,.056,.088,.004),(.975,.068,.042,.085,.004),
                (.994,.079,.024,.082,.003),(1,.085,.003,.081,.002)]:
            centre=p+u*(reach*t)+v*d-Z*(.016*t*t)
            chord=v*cos(a)+Z*sin(a)
            normal=Z*cos(a)-v*sin(a)
            rows.append([centre+chord*w*x+normal*h*z for x,z in
                         [(-.48,-.26),(-.5,.027),(-.464,.315),(-.372,.486),
                          (-.2,.603),(.098,.51),(.342,.306),(.496,.097),(.508,.0),
                          (.492,-.079),(.226,-.125),(-.143,-.278),(-.37,-.362)]])
        skin(rows[:11],'black')
        skin(rows[10:13],'trim')
        skin(rows[12:],'axle')


def propulsion(s,dy,boom_x,boom_y):
    part('arms')
    end=Vector((s*boom_x, dy*boom_y, .708))
    start=Vector((s*.171,dy*.152,.561))
    axis=(end-start).normalized()
    yaw=math.atan2(axis.y,axis.x)
    normal=Z.cross(axis).normalized()
    # Carbon boom with a clasp, index collar and carrier.
    cylinder(start,end,.046,'black',32)
    def at(k):
        return start.lerp(end,k)
    for k,r,length,mat in [(.083,.057,.087,'cast'),(.174,.065,.093,'axle'),
                             (.231,.069,.019,'trim'),(.287,.059,.068,'satin'),
                             (.329,.053,.017,'seal'),(.804,.049,.033,'ochre'),
                             (.858,.048,.056,'black'),(.939,.067,.093,'cast')]:
        disc(at(k),axis,length,r,mat,28)
    for side in SIGNS:
        p=at(.186)+side*normal*.061
        disc(p,normal,.024,.036,'satin',22)
        bolt(p+side*normal*.013,side*normal,.014,'alloy')
        tubing([at(.164)+normal*side*.054,at(.33)+normal*side*.041+Z*.038,
                at(.41)+normal*side*.04+Z*.024],.008,'black')
    box(at(.246)+Z*.061,(.147,.054,.039),'axle',.012,rot(y=-.222,z=yaw))
    box(at(.271)+Z*.08,(.093,.041,.015),'trim',.006,rot(y=-.225,z=yaw))
    tubing([at(.033)-.049*Z,at(.208)-.087*Z,at(.32)-.061*Z,
            at(.538)-.053*Z,at(.867)-.073*Z,end-.054*Z],.011,'seal',9)
    # Low motor bell, radial cooling slots and the four mounting screws.
    disc(end-Z*.034,Z,.097,.094,'axle',44)
    disc(end-Z*.079,Z,.031,.071,'shadow',36)
    disc(end-Z*.089,Z,.017,.044,'red' if dy>0 else 'track',32)
    for h,d,r,m in [(.013,.021,.093,'satin'),(.033,.025,.084,'black'),
                    (.049,.009,.084,'trim'),(.061,.019,.079,'cast'),
                    (.073,.013,.072,'axle')]:
        disc(end+Z*h,Z,d,r,m,44)
    for j in range(18):
        a=j*TAU/18
        u=X*cos(a)+Y*sin(a)
        box(end+Z*.027+u*.082,(.013,.017,.029),'axle',.003,rot(z=a),1)
        box(end+Z*.071+u*.054,(.032,.012,.011),'shadow',.003,rot(z=a+.238),1)
    for j in range(4):
        a=j*TAU/4
        bolt(end-Z*.073+(X*cos(a)+Y*sin(a))*.079,-Z,.009,'satin')
    propeller(end+Z*.092,X if s==dy else Y,3.295/2-boom_x,s*dy)


def drone():
    # Centre diagonal, with two diagonally opposite rotors shown athwart
    # and the other two lengthwise. Blade shaping is illustrative.
    difference = (3.295 - 2.870) / 2
    boom_x = (math.sqrt(2 * 1.135**2 - difference**2) + difference) / 2
    boom_y = boom_x - difference
    assert abs(math.hypot(boom_x, boom_y)*2 - 2.270) < 1e-6
    part("frame")
    box((0,0,.551),(.579,.619,.171),"black",.076,n=5)
    # Seated battery, recessed top cover and carrying handle.
    box((0,.054,.693),(.535,.585,.155),'paint',.077,n=5)
    box((0,-.071,.753),(.382,.316,.098),'black',.035,n=5)
    box((0,-.077,.793),(.347,.279,.046),'axle',.023,n=5)
    tubing([(-.107,-.087,.798),(-.103,-.087,.86),(.103,-.087,.86),
            (.107,-.087,.798)],.019,'satin',14)
    box((0,-.09,.857),(.168,.043,.049),'black',.017)
    for j in range(6):
        box((0,-.187+j*.043,.81),(.292,.009,.019),'axle',.004,n=2)
    for s in SIGNS:
        for t in SIGNS:
            x,y=s*.148,-.071+.111*t
            bolt((x,y,.817),Z,.008,'satin')
        box((s*.202,-.082,.758),(.047,.138,.046),'trim',.012)
        box((s*.289,-.027,.543),(.068,.437,.074),'cast',.016)
        tubing([(s*.264,-.247,.558),(s*.331,-.157,.53),
                (s*.328,.163,.514),(s*.25,.222,.339)],.012,'seal',9)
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
    disc((0,.424,.45),Y,.052,.116,'trim',44)
    for j in range(21):
        a=TAU*j/21
        box((.116*sin(a),.424,.45+.116*cos(a)),(.012,.044,.013),'ochre',.003,rot(y=a),2)
    for s in SIGNS:
        for j in range(3):
            box((s*.245,.117-j*.085,.377),(.04,.036,.233),'shell',.014,rot(x=.153))
        disc((s*.149,.139,.205),Z,.09,.059,'satin',24)
        tubing([(s*.148,.137,.176),(s*.256,.192,.139),(s*.334,.319,.152),
                (s*.31,.407,.328)],.014,'black',10)
    disc((0,.196,.142),Z,.057,.082,'axle',28)
    disc((0,.196,.109),Z,.021,.071,'trim',28)
    part("sensor")
    box((0,-.353,.605),(.331,.15,.149),"axle",.062,n=4)
    box((0,-.422,.61),(.293,.05,.094),"black",.024)
    for x in (-.096,0,.096):
        disc((x,-.46,.612),Y,.046,.035,"steel")
        disc((x,-.481,.612),Y,.012,.026,"screen")
    disc((0,.185,.796),Z,.071,.152,"axle",56)
    disc((0,.185,.852),Z,.054,.136,'shell',56)
    spin((0,.185,0),[(.85,.112),(.856,.137),(.873,.127),(.893,.077),(.899,.036),
                       (.897,.031),(.886,.067)],'shell',56,Z)
    disc((0,.185,.895),Z,.01,.037,'shell',36)
    for x in (-.096,0,.096):
        ring((x,-.49,.612),.025,.003,'satin',Y,28)
        disc((x,-.49,.612),Y,.009,.016,'darkChrome',24)
        disc((x,-.496,.612),Y,.003,.012,'lens',24)
    for s in SIGNS:
        box((s*.184,-.36,.591),(.046,.072,.084),'shell',.019)
        disc((s*.182,-.395,.597),Y,.016,.018,'lamp',18)
        box((.104*s,-.349,.669),(.052,.014,.016),'black',.006,n=2)
        bolt((.097*s,-.348,.681),Z,.006,'alloy',None)
    for s in SIGNS:
        part("skids")
        x=s*.42
        rod([(x,-.513,.092),(x,-.38,.029),(x,.405,.029),(x,.529,.078)],.029,"black",20)
        for dy in SIGNS:
            cylinder((x*.477,dy*.249,.537),(x,dy*.317,.048),.024,"axle",18)
            disc((x,dy*.317,.048),Y,.101,.039,"black")
            disc((x,dy*.383,.048),Y,.068,.039,'seal',18)
            a=Vector((x*.477,dy*.249,.537))
            b=Vector((x,dy*.317,.048))
            for t in (.053,.142,.922):
                disc(a.lerp(b,t),b-a,.045,.033,'satin',24)
            bolt((x+s*.039,dy*.317,.048),s*X,.011,'alloy')
            propulsion(s,dy,boom_x,boom_y)
            part("skids")
        part("spray")
        x=s*.786
        rod([(s*.215,.231,.436),(s*.399,.537,.39),(x,.686,.346)],.024,"axle",14)
        rod([(s*.143,.307,.326),(s*.357,.61,.357),(x,.723,.319)],.011,"rubber",10)
        cylinder((x,.699,.36),(x,.699,.241),.048,"black",28)
        disc((x,.699,.278),Z,.048,.049,"trim",28)
        disc((x,.699,.212),Z,.025,.083,'axle',36)
        ring((x,.699,.205),.082,.006,'black',Z,28)
        disc((x,.699,.191),Z,.014,.066,'satin',32)
        for j in range(16):
            a=TAU*j/16
            box((x+.07*cos(a),.699+.07*sin(a),.197),(.022,.008,.017),'black',.002,rot(z=a),1)
        tubing([(x,.699,.29),(x+.072*s,.653,.226),
                (x+.072*s,.608,.388),(s*.578,.471,.379),(s*.268,.388,.319)],.008,'seal')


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
    for i in range(4):
        disc((.0875,.026,.039+.019*i),Z,.012,.021,'black',32)
    for a in range(8):
        w=TAU*a/8
        bolt((.0875+.048*cos(w),.02+.048*sin(w),.024),Z,.0038,'satin')
    box((.0875,.036,.185),(.104,.031,.091),'axle',.008)
    for s in SIGNS:
        for k in SIGNS:
            bolt((.0875+s*.039,.052,.185+k*.034),Y,.004,'satin')
    part("display")
    pivot=Vector((.0875,.0,.214))
    tilt=rot(x=-.14)
    def screen(x,z,depth):
        return pivot+tilt@Vector((x,-depth,z))
    # Outside shell including the flush screen. Sharp corners are bevelled
    # inside the 275 x 180 x 40 mm reference box.
    box(screen(0,0,-.0002),(.274,.0396,.18),'black',.014,tilt,8)
    box(screen(0,0,.003),(.275,.003,.179),'axle',.0014,tilt,4)
    box(screen(0,0,.016),(.262,.007,.166),'seal',.003,tilt,5)
    # Chassis seam and a black border around the active area. Do not
    # extend controls or fasteners outside the reference housing.
    for s in SIGNS:
        for t in SIGNS:
            bolt(screen(.12*s,.072*t,.0167),tilt@-Y,.003,'satin',None)
        for i in range(17):
            box(screen(s*(.034+i*.005),.042,-.0197),(.002,.00058,.04),'axle',0,tilt)
    for j in range(6):
        box(screen(-.04+.004*j,-.076,.0194),(.0015,.0008,.004),'mesh',0,tilt)
    for j in range(3):
        disc(screen(.119,.031-.023*j,.01941),tilt@Y,.00094,.006,'axle',32)
        box(screen(.119,.031-.023*j,.01991),(.007,.00018,.0012),'alloy',0,tilt)
    box(screen(.119,.031,.01991),(.0012,.00018,.007),'alloy',0,tilt)
    disc(screen(.119,-.046,.01947),tilt@Y,.00095,.0027,'track',20)
    lettering('AT2',lambda u,v,h: screen(u,-.076+v,.0197+h),
              .016,.0045,.00026,'satin')
    # A 10.1 inch diagonal at 1280:800, using the pixel aspect to illustrate
    # the active area. Recessed glass and markings are not additional depth.
    pixel=10.1*.0254 / math.hypot(1280,800)
    box(screen(0,0,.0192),(pixel*1280,.0016,pixel*800),"screen",.0007,tilt,3)
    part('guidance')
    # An illustrative agricultural guidance view in receding perspective.
    # All markings are geometry. No screenshot, external map or live fixes.
    def quad(corners,depth,colour):
        plate([screen(x,z,depth) for x,z in corners],tilt@Y*.00012,colour)
    def stroke(a,b,thickness,depth,colour):
        cylinder(screen(*a,depth),screen(*b,depth),thickness,colour,8)
    def row(k,w,depth,colour):
        pts=[]
        for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]:
            u=(k+i*w)*(.024 if j<0 else .0053)-.012
            pts.append((max(-.107,min(u,.079)),.042 if j>0 else -.065))
        if pts[0]!=pts[1]:
            quad(pts,depth,colour)
        elif pts[2]!=pts[3]:
            # Clip the two outer perspective wedges at the screen bezel.
            quad(pts[1:],depth,colour)
    for j in range(-6,7):
        row(j,.496,.02031,'paint' if j%2 else 'field')
    for j,z in enumerate([-.053,-.036,-.021,-.008,.003,.012,.02,.027,.033,.038]):
        stroke((-.106,z),(.078,z),.00027,.02057,'field' if j%2 else 'axle')
    for j in (-3,-2,2,3):
        row(j,.017,.02073,'track')
    row(0,.041,.02089,'trim')
    # Position marker, a guidance bar and abstract instrument icons.
    quad([(-.026,-.043),(-.012,-.009),(.002,-.043),(-.012,-.037)],.02117,'shell')
    quad([(-.012,-.012),(-.011,-.036),(.0,-.042)],.02137,'alloy')
    box(screen(-.011,.055,.0206),(.096,.0004,.016),'axle',.00018,tilt)
    for i in range(13):
        x=-.011+(i-6)*.0065
        disc(screen(x,.055,.021),tilt@Y,.00041,.0029 if i==6 else .0019,
             'trim' if i==6 else 'track',16)
    for j in range(4):
        box(screen(-.099+.004*j,.052+.0018*j,.0206),(.0021,.0004,.0035+j*.0035),'track',0,tilt)
    box(screen(.092,0,.02073),(.022,.0006,.126),'black',.00028,tilt)
    for j in range(4):
        h=.044-j*.029
        disc(screen(.092,h,.02124),tilt@Y,.0005,.009,'paint' if j==3 else 'axle',20)
        if j<2:
            stroke((.087,h),(.097,h),.00082,.02191,'shell')
            if j==0:
                stroke((.092,h-.005),(.092,h+.005),.00082,.02191,'shell')
        elif j==2:
            for k in (-1,0,1):
                stroke((.087,h+k*.003),(.097,h+k*.003),.00062,.02191,'shell')
        else:
            quad([(.089,h+.005),(.098,h),(.089,h-.005)],.02191,'shell')
    part("mount")
    disc((-.144,0,.008),Z,.016,.055,"black",52)
    disc((-.144,0,.156),Z,.288,.011,"steel",32)
    disc((-.144,0,.295),Z,.028,.025,"black")
    disc((-.144,0,.015),Z,.013,.047,'satin',56)
    for i in range(6):
        a=TAU*i/6
        bolt((-.144+.037*cos(a),.037*sin(a),.022),Z,.004)
    for h in (.038,.233,.294):
        ring((-.144,0,h),.012,.0025,'satin',Z,32)
    part("receiver")
    disc((-.144,0,.321),Z,.024,.08,"paint",64)
    disc((-.144,0,.336),Z,.006,.081,"trim",64)
    spin((-.144,0,0),[(.338,.058),(.338,.079),(.341,.08),(.349,.0784),
         (.367,.066),(.371,.059),(.3735,.043),(.373,.034),(.362,.035)],
         'shell',80,Z)
    disc((-.144,0,.3695),Z,.008,.043,'shell',64)
    ring((-.144,0,.34),.0788,.0016,'satin',Z,64)
    ring((-.144,0,.314),.0797,.00094,'black',Z,64)
    for j in range(6):
        a=TAU*j/6
        bolt((-.144+.067*cos(a),.067*sin(a),.309),Z,.002,'black',None)
    for i in range(4):
        box((-.159+i*.01,-.0785,.321),(.008,.003,.006),'black',.0014)
    for i in range(4):
        box((-.159+i*.01,-.079,.321),(.006,.003,.004),"track",.0009)
    part("cable")
    tubing([(-.119,.031,.31),(-.116,.035,.228),(-.135,.036,.111),
            (-.116,.043,.033),(-.044,.066,.009),(.048,.072,.042),
            (.074,.057,.118),(.051,.047,.137),(.046,.034,.149)],
           .0049,'rubber',12,8,.381)
    for j in range(5):
        disc((-.118,.032,.284+j*.004),Z,.0027,.0079,'black',20)
    disc((-.119,.032,.305),Z,.008,.0091,'steel',20)
    for j in range(4):
        disc((.047+j*.00073,.034+j*.001,.141+j*.003),
             Vector((.27,.43,1)),.002,.0076,'seal',16)


def rover_tire(x,y,side):
    # The bounding box includes tread and hub. Correct the tyre itself,
    # not the axle stations or the mounting points of the sensors.
    verts=vertices()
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
    box((0,0,.327),(.497,.858,.119),'paint',.031,n=6)
    box((0,0,.381),(.483,.801,.026),'black',.01)
    box((0,0,.394),(.446,.766,.01),'axle',.004)
    # Bolted top plate, profiled side rails and underside service hatch.
    for j in range(9):
        y=-.32+j*.08
        box((0,y,.398),(.334,.009,.006),'satin',.002,n=2)
    box((0,0,.151),(.336,.609,.038),'black',.012)
    for s in SIGNS:
        box((s*.221,0,.282),(.039,.822,.137),'paint',.017)
        box((s*.239,0,.354),(.027,.827,.039),'black',.008)
        box((s*.24,0,.312),(.018,.434,.053),'trim',.007)
        for j in range(6):
            y=-.285+.114*j
            bolt((s*.244,y,.338),s*X,.008,'satin')
        def mark(u,v,h):
            return s*(.25+h),s*u,.309+v
        lettering('A300',mark,.122,.029,.002,'black')
        box((s*.228,0,.195),(.031,.193,.095),'cast',.01)
        for j in range(7):
            box((s*.245,.022*(j-3),.194),(.011,.011,.063),'shadow',.003,rot(x=-.253),2)
        # Recessed LED array and corner protection.
        box((0,s*.425,.237),(.424,.036,.168),'seal',.011)
        box((0,s*.441,.262),(.376,.019,.151),'cast',.006)
        for k in SIGNS:
            box((k*.166,s*.441,.325),(.107,.039,.047),'black',.009)
            box((k*.166,s*.46,.326),(.093,.009,.032),'red' if s>0 else 'lamp',.004)
            for j in range(6):
                x=k*(.131+.014*j)
                box((x,s*.466,.326),(.01,.005,.022),'amber' if s>0 else 'ice',.002,n=2)
            tubing([(k*.199,s*.354,.314),(k*.212,s*.445,.263),
                    (k*.17,s*.454,.187),(k*.133,s*.447,.159)],.013,'black')
    box((0,-.452,.239),(.202,.038,.166),'blue',.015)
    box((0,-.468,.239),(.173,.021,.138),'black',.009)
    box((0,.454,.287),(.116,.017,.079),'satin',.006)
    box((0,.464,.287),(.096,.005,.061),'shell',.002)
    for j in range(4):
        box((-.016,.468,.269+.012*j),(.044,.003,.005),'black',0)
    for x in (-.156,.156):
        disc((x,.356,.407),Z,.02,.029,'trim',26)
        disc((x,.356,.424),Z,.024,.021,'red',28)
    for s in SIGNS:
        for k in SIGNS:
            at=Vector((s*.193,k*.281,.424))
            disc(at,Z,.069,.012,'axle',16)
            disc(at+Z*.035,Z,.012,.036,'black',26)
            disc(at+Z*.045,Z,.015,.034,'shell',26)
    for s in SIGNS:
        box((s*.233,0,.377),(.035,.836,.022),'trim',.008)
        box((0,s*.465,.178),(.449,.060,.069),'black',.021)
        for k in range(9):
            box(((k-4)*.043,s*.494,.18),(.016,.002,.042),'axle',.0009,n=1)
        for x in (-.155,.155):
            cylinder((x,s*.391,.227),(x,s*.457,.259),.022,"steel",20)
            cylinder((x,s*.431,.237),(x,s*.461,.182),.022,'satin',16)
            bolt((x,s*.476,.182),s*Y,.016,'steel')
        for j in range(10):
            box((s*.174,-.306+j*.068,.4),(.032,.024,.005),'black',.002,n=2)
            bolt((s*.174,-.306+j*.068,.402),Z,.005,'steel')
        disc((s*.218,0,.399),Y,.695,.007,'satin',16)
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
    # Foredeck directional unit and protective ribs. Shallow bevels on
    # each optical window catch the edge light individually.
    box((0,-.237,.436),(.244,.158,.076),'black',.017)
    box((0,-.286,.474),(.208,.099,.068),'cast',.012)
    box((0,-.332,.47),(.175,.014,.047),'screen',.005)
    for s in SIGNS:
        box((s*.113,-.252,.451),(.016,.158,.114),'paint',.007)
        for j in range(4):
            box((s*.107,-.289+j*.026,.504),(.021,.013,.018),'axle',.005,n=2)
        bolt((s*.123,-.281,.452),s*X,.007,'steel')
    disc((0,-.204,.479),Z,.098,.053,'axle',32)
    disc((0,-.204,.543),Z,.045,.063,'darkChrome',44)
    disc((0,-.204,.569),Z,.019,.066,'satin',44)
    for j in range(3):
        ring((0,-.204,.503-.015*j),.054,.003,'black',Z,26)
    tubing([(.093,-.196,.446),(.103,-.152,.485),(.084,-.099,.422),
            (.011,-.128,.402)],.008,'seal',9)
    part('mast')
    # Sliding aluminium mast, cable strain reliefs and a two-axis camera.
    disc((0,.168,.619),Z,.44,.037,'black',40)
    disc((0,.168,.421),Z,.05,.082,'satin',40)
    disc((0,.168,.489),Z,.103,.049,'axle',36)
    for j in range(10):
        a=TAU*j/10
        bolt((.067*cos(a),.168+.067*sin(a),.444),Z,.008)
    for s in SIGNS:
        disc((s*.027,.144,.669),Z,.327,.006,'satin',14)
        disc((s*.154,.123,.583),Z,.356,.006,'black',12)
        disc((s*.154,.123,.431),Z,.05,.019,'axle',20)
        disc((s*.154,.123,.761),Z,.017,.009,'seal',12)
        rod([(s*.127,.16,.4),(s*.127,.16,.466),(s*.026,.168,.572)],.012,'steel')
        box((s*.127,.16,.409),(.043,.066,.021),'axle',.009)
    for z in (.55,.711,.793):
        disc((0,.168,z),Z,.027,.044,'satin',34)
        box((.042,.166,z),(.035,.039,.031),'cast',.007)
        bolt((.061,.167,z),X,.006)
    tubing([(.021,.234,.398),(.065,.266,.478),(.05,.195,.546),(.055,.202,.719),
            (.053,.202,.803),(.059,.22,.865)],.008,'seal',10)
    disc((0,.168,.821),Z,.039,.079,'black',40)
    disc((0,.168,.852),Z,.042,.097,'shell',56)
    disc((0,.168,.876),Z,.023,.096,'satin',52)
    # Shell halves swivel around a transverse trunnion.
    cam=Vector((0,.168,.974))
    spin(cam,[(-.094,.039),(-.081,.077),(-.056,.091),(-.04,.097),
              (.04,.097),(.056,.091),(.081,.077),(.094,.039)],'shell',64)
    disc(cam,X,.229,.04,'satin',42)
    for s in SIGNS:
        plate([(s*.107,.168+u,h) for u,h in [(-.033,.871),(-.04,.966),
              (-.025,1.007),(.025,1.007),(.04,.966),(.033,.871)]],X*.019,'shell',.007)
        disc(cam+s*X*.116,X,.016,.034,'black',32)
        bolt(cam+s*X*.125,s*X,.008,'steel')
    box((0,.167,1.06),(.121,.139,.028),'shell',.012)
    disc(cam-Y*.074,Y,.069,.076,'black',54)
    ring(cam-Y*.108,.067,.005,'satin',Y,44)
    disc(cam-Y*.109,Y,.012,.049,'darkChrome',44)
    disc(cam-Y*.119,Y,.01,.038,'screen',40)
    disc(cam-Y*.126,Y,.008,.025,'mirror',36)
    disc(cam-Y*.131,Y,.006,.021,'lens',32)
    for j in range(12):
        a=j*TAU/12
        disc(cam-Y*.11+(X*sin(a)+Z*cos(a))*.058,Y,.009,.004,'lamp',10)
