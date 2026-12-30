"""Tyres, chassis and coachwork for the four exhibition tractors."""
import hall_geometry as geometry
from hall_bonnet import hood
from hall_cabin import cab
from hall_linkage import rear_linkage
from mathutils import Vector

from hall_geometry import (component, SIGNS, TAU, X, Y, Z, bolt, box, cos, cylinder,
                           disc, lettering, part, plate, ring, rod, rot, sin, skin,
                           spin, tubing)


def chevrons(c, rr, hw, count, dense):
    """Moulded, staggered traction bars wrapping over the shoulder.

    Each rib bends along the tread. A wider foot keys into the casing,
    a chamfer forms the wear surface and a rounded lip ends the shoulder.
    """
    cross = [(-.644, -.26), (-.501, .13), (-.456, .82), (-.416, .96), (-.328, 1),
             (.317, 1), (.404, .98), (.452, .894), (.508, .13), (.651, -.26)]
    # x as fraction of half-width, sweep angle, carcass radius, tread depth,
    # width of bar. The slight hook on the shoulder is visible in side view.
    sections = [
        (-.074, -.039, .929, .032, .66), (-.052, -.034, .930, .061, .94),
        (.012, -.022, .931, .069, 1), (.30, .044, .932, .068, .97),
        (.59, .108, .927, .068, .94), (.784, .158, .906, .066, .93),
        (.894, .18, .869, .055, 1.11), (.953, .19, .812, .048, 1.10),
        (.978, .182, .784, .045, .864), (.997,.161,.749,.031,.687),
        (1.001, .152, .734, .012, .437),
    ]
    if not dense:
        sections = [sections[j] for j in (0, 1, 3, 5, 6, 8)]
        cross = [cross[j] for j in (0, 2, 4, 5, 7, 9)]
    pitch = TAU / count
    for i in range(count):
        for sign in SIGNS:
            rows = []
            for x, sweep, r, depth, width in sections:
                arc = pitch * (i + .226*sign) + sweep * .298/pitch
                row = []
                for j, h in cross:
                    a = arc + pitch*j*.318*width
                    radius = (r + depth*h)*rr
                    shoulder = x + max(0, x-.8) * (min(h, .9)-.45)*.23
                    row.append(c + Vector((sign*hw*shoulder, radius*sin(a), radius*cos(a))))
                rows.append(row)
            skin(rows, 'lug')


def tire(c, radius, width, side, rim="rim", lugs=20, bolts=8, detailed=True,
         drive=None, size_text=None):
    rr, hw = radius, width*.5
    c = Vector(c)
    axis = side * X
    front = drive == 'front'
    rear = drive == 'rear'
    stub = 1. if size_text else .75
    r = rr*(.523 if front else .56)
    n = 72 if detailed else 40

    def p(x):
        return c + axis * (x*hw)

    # Both sidewalls turn smoothly onto the crown and the rolled bead seat.
    section = [(0, .933), (.43, .931), (.64, .923), (.768, .908),
               (.866, .878), (.941, .822), (.986, .755), (.998, .717),
               (1., .691), (.992, .651), (.965, .605), (.932, .575),
               (.923, .562), (.902, .559), (.883, r/rr-.032)]
    spin(c, [(x*hw*s, z*rr) for s in SIGNS for x, z in
             (list(reversed(section[1:])) if s < 0 else section)], 'rubber', n)
    chevrons(c, rr, hw, lugs, detailed)
    if detailed:
        for x, radius, depth in [(.946, .596, .006), (.978, .633, .003),
                                 (.989, .646, .004), (.979, .772, .004), (.954, .8, .003)]:
            ring(p(x), radius*rr, depth*rr, 'sidewall', axis, n)
        for j in range(30):
            if j < 4 or j > 26 or 11 < j < 19:
                continue
            a = TAU*j/30
            u = Y*sin(a)+Z*cos(a)
            t = Y*cos(a)-Z*sin(a)
            for e in (-.013, .013):
                line = p(.995) + u*(rr*.702) + t*e*rr
                cylinder(line-u*.041*rr-t*.013*rr, line+u*.041*rr+t*.013*rr,
                         .0037*rr, 'sidewall', 5)
        if size_text:
            def stamp(u, v, h):
                a = side*u/(rr*.707)
                return p(1-(v/rr)**2*6) + axis*h + (Y*sin(a)+Z*cos(a))*(rr*.707+v)
            lettering(size_text, stamp, rr*.662, rr*.064, .009*rr, 'sidewall')

    # Deep-drawn rim with a return hem at both edges and a rolled shoulder.
    profile = [(-.88, 1.013), (-.89, .945), (-.75, .927), (-.55, .925),
               (-.45, .844), (.12, .844), (.27, .864), (.36, .903),
               (.71, .905), (.79, .92), (.842, .955), (.894, .976),
               (.913, .979), (.934, .998), (.928, 1.036), (.909, 1.043),
               (.882, 1.026), (.85, 1.), (.77, .991), (.42, .956), (-.83, .987)]
    spin(c, [(x*hw, z*r) for x, z in profile], rim, n, axis)
    spin(c, [(-.36*hw, r*.143), (-.36*hw, r*.68), (-.114*hw, r*.882),
             (.193*hw, r*.877), (.251*hw, r*.823), (.24*hw, r*.788),
             (.123*hw, r*.75), (.077*hw, r*.703), (.084*hw, r*.67),
             (.387*hw, r*.55), (.414*hw, r*.491), (.414*hw, r*.39),
             (.499*hw, r*.38), (.508*hw, r*.345), (.508*hw, r*.143)], rim, n, axis)
    hub = 'paint' if front else rim
    disc(p(-.50), X, hw*.58, r*.488, 'axle', 32)
    if rear:
        # Concentric centre weights and splined axle stub.
        spin(c, [(x*hw,z*r) for x,z in [(.28,.694),(.32,.739),(.512,.739),
             (.58,.709),(.586,.585),(.58,.567),(.51,.536),(.358,.536)]], rim, n, axis)
        disc(p(.586), axis, hw*.234, r*.31, 'rim', 48)
        disc(p(.75), axis, hw*.134, r*.181, 'satin', 36)
        disc(p(.75+.224*stub), axis, hw*(.448*stub-.054), r*.128, 'steel', 36)
        disc(p(.75+.422*stub), axis, hw*.012, r*.105, 'cast', 28)
        disc(p(.75+.436*stub), axis, hw*.026, r*.058, 'steel', 6)
    else:
        spin(c, [(x*hw,z*r) for x,z in [(.473,.327),(.657,.327),(.72,.309),
            (.726,.285),(.847,.27),(.876,.244),(.88,.21),(.86,.20),
            (.86,.028),(.45,.028)]], hub, n, axis)
        disc(p(.846), axis, hw*.074, r*.058, hub, 32)
        ring(p(.689), r*.304, r*.012, 'satin', axis, 42)
    if detailed:
        # Rolled bead lip and the steps between the conical web and the barrel.
        for depth, radial, size in ((.895, .979, .008),(.369,.899,.009),(.407,.492,.008)):
            ring(p(depth),r*radial,r*size,rim,axis,n)
        for j in range(bolts):
            a = TAU*j/bolts
            u = Y*cos(a)+Z*sin(a)
            bolt(p(.434)+u*(.424*r), axis, .042*r, 'alloy')
            if rear:
                disc(p(.589)+u*(.64*r), axis, .009*rr, .061*r, 'cast', 16)
                bolt(p(.612)+u*(.64*r), axis, .033*r, rim, None)
                bolt(p(.711)+u*(.246*r), axis, .031*r, 'steel', None)
                # Radial blocks of the removable wheel weight.
                a += TAU/bolts*.5
                u = Y*cos(a)+Z*sin(a)
                box(p(.526)+u*(.647*r), (hw*.169,r*.145,r*.136), rim, r*.023,rot(x=a),2)
            else:
                u = Y*cos(a+.15) + Z*sin(a+.15)
                disc(p(.148)+u*(.711*r), axis, .008*rr, .073*r, 'cast', 16)
                disc(p(.164)+u*(.711*r), axis, .005*rr, .058*r, 'shadow', 16)
        # Replace the painted-on valve dot with a tilted stem and cap.
        stem = p(.73) + (Y*.55-Z*.835)*(.913*r)
        end = stem + (axis*.64+Z*.76)*(.107*r)
        cylinder(stem, end, .018*r, 'stem', 9)
        cylinder(end, end+Z*.026*r, .022*r, 'black', 9)


def fender(x, y, z, r, width, rear, color, oval=False):
    """Crowned mudguard over the wheel, turned return and an inset black liner."""
    sign = 1 if x > 0 else -1
    a0, a1 = (-1.10, .970) if rear else (-.551, .938)

    def p(a, dx, dz):
        taper = (1-.132*max(0,(a-.54)/.45)**2) if not rear else 1.
        return Vector((x + sign*.5*width*dx*taper,
                       y + (r+dz)*sin(a), z + (r+dz)*cos(a)))

    def shell(profile, start, stop, material):
        rows = []
        for i in range(39):
            a = start+(stop-start)*i/38
            rows.append([p(a,u,v) for u,v in profile])
        skin(rows,material)

    shell([(-.992,.009),(-.953,.034),(-.836,.052),(-.489,.063),
           (.312,.059),(.779,.044),(.914,.031),(.981,.022),(1,.008),
           (.995,-.019),(.964,-.036),(.912,-.037),(.887,-.014),
           (.827,.005),(.316,.02),(-.573,.021),(-.954,-.01)], a0,a1,color)
    shell([(-.892,-.019),(-.815,.011),(.705,.007),(.952,-.019),
           (.978,-.045),(.974,-.062),(.909,-.064),(.856,-.036),
           (.511,-.021),(-.76,-.021)], a0-.017,a1+.012,'black')
    if not rear:
        shell([(-.56,.064),(-.4,.071),(-.29,.061),(-.55,.056)], -.42,.863,color)
        for f in (-.082, .1):
            tubing([p(f,-.996,-.019),p(f,-1.08,-.094),
                    (x-sign*width*.52,y+.036,z+.242)],.018,'cast',8)
            bolt(p(f,-.816,.052),Z,.012,'satin')
        return
    # Curved inboard quarter panel from the sill to the lamp carrier.
    line = [p(a0+(a1-a0)*j/24, -.942, .022) for j in range(25)]
    plate([*line,(line[-1].x,line[-1].y,z+.352),(line[0].x,line[0].y,z+.352)],
          X*.043, color)
    shell([(-.825,.054),(-.774,.066),(-.754,.068),(-.589,.066),(-.716,.051)],-.874,.719,color)
    # Tail light, amber outboard section and steel mounting plate.
    a = .798
    c = p(a,.198,.064)
    frame = rot(x=-.14,z=-sign*.095)
    if oval:
        def marker(offset, width, height, material):
            sections = []
            for dy, f in ((-.021,.81),(-.01,.976),(.014,1),(.027,.932),(.034,.719),(.038,.36)):
                sections.append([c+frame @ Vector((f*width*cos(i*TAU/36),offset+dy,
                                                   f*height*sin(i*TAU/36))) for i in range(36)])
            skin(sections,material)
        marker(.008,.179,.084,'seal')
        marker(.043,.161,.069,'red')
        for j in range(5):
            u=(j-2)*.018
            length=.115-abs(u)
            cylinder(c+frame @ Vector((-length,.079,u)), c+frame @ Vector((length,.079,u)),
                     .003,'red',8)
        box(c + frame @ Vector((sign*.207,.036,-.009)), (.061,.038,.077), 'amber',.019,frame)
    else:
        box(c, (.389,.126,.169),'black',.046,frame,4)
        box(c+frame @ Vector((0,.061,0)),(.347,.038,.124),'seal',.018,frame)
        for m,dx,span in [('red',-.057,.209), ('amber',.111,.107)]:
            lens = c+frame @ Vector((sign*dx,.078,0))
            box(lens,(span,.046,.102),m,.022,frame,3)
            for j in range(5):
                box(lens+frame @ Vector((0,.024,(j-2)*.014)),(span-.041,.005,.005),
                    m,.001,frame,1)
    for du in (-.42,.61):
        bolt(p(.721,du,.052),Z,.012,'steel')
    # Rear implement control switches embedded in the upper part of the fender.
    control = p(.427,.557,.063)
    frame = rot(x=-.427)
    box(control,(.114,.199,.042),'seal',.017,frame)
    for j,finish in enumerate(('black','ochre','black')):
        h = frame @ Z
        disc(control+frame @ Vector((0,(j-1)*.056,.023)),h,.017,.022,finish,16)
    box(p(.936,-.274,.053),(.36,.064,.114),'black',.02,rot(x=-.16))
    box(p(.946,-.274,.079),(.227,.036,.07),'red',.016,rot(x=-.16))


def running_gear(front, rear, front_r, rear_r, front_track, track, mudguard_width, kind):
    jd = kind == 'a2'
    rim = 'rim'
    for name, cy, rad, width, spacing in [
            ('rear',rear,rear_r,.65 if jd else {'a3': .614, 'b2': .52}.get(kind,.548),track),
            ('front',front,front_r,.54 if jd else (.483 if kind == 'a3' else .425),front_track)]:
        part(name)
        steer = name == 'front'
        frame = 'paint' if jd else 'cast'
        cylinder((-spacing/2,cy,rad),(spacing/2,cy,rad),.098,frame,28)
        disc((0,cy,rad),X,.426,.211,frame,32)
        disc((0,cy-.101,rad),Y,.237,.162,frame,28)
        for s in SIGNS:
            x = s*spacing/2
            axle = s*X
            p = Vector((x,cy,rad))
            size_label = ('540/65 R30' if steer else '650/65 R42') if jd else None
            side = 'l' if s > 0 else 'r'
            component('wheel_' + name[0] + side, moving=True)
            tire(p,rad,width,s,rim,lugs=20 if steer else 22,drive=name,size_text=size_label)
            component()
            cylinder((s*.122,cy,rad), (x*.759,cy,rad),.156,frame,20,.112)
            for q in (.379,.569,.741):
                disc((x*q, cy, rad),X,.038,.158,frame,22)
            if steer:
                component('fender_' + side, moving=True)
                fender(x,cy,rad,rad+.107,width+.028,False,'paint' if jd else 'black')
                component()
                cylinder((x*.712, cy,rad-.10),(x*.683,cy,rad+.164),.103,'satin',20)
                for j in range(4):
                    bolt((x*(.341+.091*j),cy-.143,rad+.023),-Y,.017,'steel')
                # Steering link, rod ends and corrugated hydraulic line.
                tubing([(0,cy+.197,rad),(x*.639,cy+.188,rad),(x*.754,cy,rad-.041)],.031,'steel')
                disc((x*.628,cy+.188,rad),Z,.098,.051,'cast',16)
                tubing([(x*.319,cy,rad+.13),(x*.395,cy-.136,rad+.228),
                        (x*.56,cy-.082,rad+.186),(x*.688,cy,rad+.154)],.018,'seal',8)
            else:
                component('fender_' + side)
                fender(x,cy,rad,rad+.115,mudguard_width,True,'paint',jd)
                component()
                cylinder((s*.42,cy,rad+.119),(x*.664,cy-.37,rad+.787),.061,frame,18)


def deck(kind, rear, workshop=False):
    part('frame')
    jd = kind == 'a2'
    frame = 'paint' if jd else 'cast'
    # Gear case, oil pan, underslung prop shaft and cast crossmembers.
    if geometry.FINE:
        # Leave the space for the sump instead of the monolithic filler.
        box((0,.6,.785),(.641,1.879,.494),'axle',.097)
        disc((0,-.363,.991),Y,.241,.275,'cast',40)
        box((0,-1.395,.843),(.664,1.348,.198),'cast',.044)
    elif not workshop:
        box((0,.246,.785),(.641,2.587,.494),'axle',.097)
        box((0,-1.395,.981),(.677,1.348,.368),'cast',.044)
        box((0,-1.692,.832),(.588,.659,.304),'black',.053)
    box((0,.811,1.136),(1.189,1.536,.146),'axle',.051)
    disc((0,.413,.659),Y,2.489,.084,'steel',22)
    disc((0,rear,.982),Y,.707,.382,frame,28)
    for a in (-1.54,-.75,.05,.962):
        disc((0,a,.654),Y,.086,.127,'satin',24)
    for s in SIGNS:
        # Stepped longitudinal castings with through fasteners on the cheek.
        line = [(-2.195,1.18),(-1.874,1.174),(-1.125,1.128),(.02,1.074),
                (.349,.948),(.349,.661),(-.502,.645),(-.841,.691),
                (-.967,.845),(-1.684,.853),(-1.87,.722),(-2.196,.722)]
        if geometry.FINE:
            # The power pack sits between these beams, below the lifting skirt.
            line = [(y, min(z, 1.055 - .045*(y+2.195)/2.544)) for y,z in line]
        plate([(s*.357,y,z) for y,z in line],X*.143,frame,.018)
        for k in range(14):
            bolt((s*.429,-2.094+k*.156,(1.011 if geometry.FINE else 1.042)-k*.006),s*X,.017,'steel')
        for dx in (.163,.286):
            cylinder((s*dx,-2.119,.763),(s*dx,-1.631,.81),.076,'cast')
        component('fuel_tank')
        # Saddle tank with a fill neck, straps, lower guard and step supports.
        x = (.679 if geometry.FINE else .653)*s
        box((x,-.132,.876),(.417,.619,.708),'vinyl',.092,n=5)
        box((x,-.263,1.208),(.374,.328,.189),'vinyl',.057)
        box((x,-.131,.526),(.416,.636,.073),'black',.03)
        collar = Vector((x+s*.094,-.287,1.291))
        disc(collar,Z,.081,.072,'black',16)
        disc(collar+Z*.047,Z,.051,.079,'paint' if jd else 'satin',18)
        if jd and s > 0:
            cap = Vector((s*.861,-.206,1.081))
            disc(cap, X, .042, .071, 'seal',24)
            disc(cap+X*.026, X, .025, .052, 'blue',12)
            disc(cap+X*.044, X, .017, .042, 'blue',12)
        for j in range(12):
            a = TAU*j/12
            disc(collar+Vector((.079*cos(a),.079*sin(a),.048)),Z,.038,.006,'seal',6)
        for y in (-.39,.093):
            box((s*.853,y,.865),(.031,.058,.552),'cast',.012)
            bolt((s*.866,y,.629),X*s,.018)
        for j in range(3):
            if geometry.FINE:
                tubing([(s*.454,-.952,1.032),(s*(.512+.019*j),-.75,1.092+j*.024),
                        (s*(.544+.028*j),-.43,1.121+j*.047), (s*.566,-.361,1.05)],.013,'rubber',8)
                continue
            tubing([(s*.48,-.952,1.126),(s*(.572+.019*j),-.75,1.258+j*.024),
                    (s*(.592+.029*j),-.43,1.27+j*.041), (s*.529,-.361,1.05)],.013,'rubber',8)
        component()
        # Open treads and drainage gaps. Keep the steps parallel to the ground.
        for y in (-.018,.423):
            tubing([(s*.78,y,1.23),(s*.891,y,.741),(s*.952,y,.472),
                    (s*.983,y,.407)],.023,frame,10)
        for i in range(4):
            x = s*(.994-.047*i)
            z = .438+.232*i
            for y in (-.012,.423):
                box((x,y,z),(.274,.035,.078),frame,.009,n=2)
                bolt((x+s*.127,y,z),s*X,.013,'steel')
            for j in range(4):
                box((x+s*.079*(j-1.5),.204,z+.016),(.041,.421,.047),frame,.006,n=2)
            # Folded anti-slip teeth and the light strip on the edge.
            box((x+s*.134,.204,z+.007),(.02,.444,.057),'black',.004)
            for j in range(8):
                box((x+s*.124,.024+j*.051,z+.041),(.041,.024,.016),'steel',.003,n=1)
        # Perforated step apron and small amber corner reflector.
        for level in (0, 3):
            x = s*(.994-.047*level+.151)
            z = .438+.232*level
            box((x,.053,z),(.009,.08,.031),'amber',.003)
            for j in range(4):
                disc((x,.164+j*.061,z),X,.008,.012,'shadow',9)
    for y in (-.873,-.706,-.517):
        box((0,y,.825 if geometry.FINE else .949),(.903,.082,.237),'axle',.019)


def exhaust(kind):
    """Insulated silencer, punched shield, two retaining bands and open stack."""
    part('exhaust')
    jd, cvt = kind=='a2', kind=='a3'
    side = -1 if jd or cvt else 1
    x, y = side*(.636 if jd else .657), -.315 if jd else -.278
    if geometry.FINE:
        x = side*.738
    z = 2.715 if jd else 2.817 if kind == 'a1' else 2.853
    width = .092 if jd or cvt else .083
    box((x,y,1.495), (.216,.31,.594), 'black', .068, n=5)
    for u in (1.295,1.65):
        box((x,y,u), (.229,.328,.034),'satin',.013)
        bolt((x+side*.114,y,u),side*X,.013,'alloy')
    cylinder((x,y,1.487),(x,y,z+.018),width,'black',32)
    top = z-.019
    for j in range(3):
        h = 1.714 + (top-1.74)*j*.5
        ring((x,y,h),width+.009,.007,'steel',Z,28)
        bolt((x+side*(width+.021), y, h),side*X,.009,'alloy',None)
    # Perforated rolled shield; ribs terminate under the steel bands.
    n = 28 if jd else 21
    low = 1.722
    for i in range(n):
        c = Vector((x,y,low))+Vector((sin(TAU*i/n),cos(TAU*i/n),0))*(width+.009)
        cylinder(c,c+Z*(top-low),.006,'cast' if i%4 else 'satin',6)
    for j in range(16):
        disc((x,y,low+.023+j*(top-low)/16),Z,.007,width+.013,'cast',24)
    disc((x,y,top-.027),Z,.069,width+.01,'black',32)
    disc((x,y,top+.009),Z,.023,width+.009,'satin',32)
    center = Vector((x,y,z))
    rake = -1 if jd or kind=='a1' else 1
    tip = center + Vector((side*.038,rake*.186,.237))
    rows=[]
    for t in range(13):
        f=t/12
        a = f*1.137
        tangent = Vector((side*sin(a)*.197,rake*sin(a)*.98,cos(a))).normalized()
        normal = tangent.cross(X).normalized()
        bitangent = tangent.cross(normal).normalized()
        c = center+Vector((side*.046*(1-cos(a)), rake*.246*(1-cos(a)),.231*sin(a)))
        if t == 12:
            c = tip
        row = [c+(normal*cos(TAU*i/28)+bitangent*sin(TAU*i/28))*(.079-.014*f)
               for i in range(28)]
        rows.append(row)
    skin(rows,'black')
    disc(tip+tangent*.0008,tangent,.002,.062,'satin',28)
    disc(tip+tangent*.0022,tangent,.001,.059,'shadow',28)
    # The cap front face and the heat shield have distinct finishes.
    for h in (1.881,2.626):
        rod([(x,y,h),(x*.984,y+.114,h),(x*.944,-.061,h-.021)],.013,'black')


def weights(rear,length,kind):
    """Suitcase ballast on a longitudinal mounting plate."""
    front = rear+1.287-length
    n = 14 if kind == 'a3' else 12
    pitch = .078 if n == 12 else .08
    total = pitch*n
    color = 'cast' if kind=='a1' else 'black'
    box((0,front+.33,.62),(total+.069,.612,.134),'axle',.026)
    box((0,front+.525,.859),(.798,.431,.378),'cast',.056)
    for j in range(n):
        x = (j-(n-1)*.5)*pitch
        profile = [(0,.699),(0,1.004),(.029,1.054),(.074,1.069),
                   (.153,1.069),(.165,1.027),(.292,1.027),(.315,1.098),
                   (.401,1.091),(.445,.977),(.403,.92),(.366,.892),
                   (.366,.802),(.456,.72),(.429,.67),(.027,.67)]
        plate([(x,front+y,z) for y,z in profile],X*(pitch-.005),color,.008,2)
        box((x,front+.22,1.094),(.055,.24,.035),color,.009,n=2)
        for f in (.113,.326):
            box((x,front+f,1.061),(.054,.029,.075),color,.009,n=1)
        for u in (.751,.958):
            disc((x,front+.0035,u),Y,.007,.011,'satin',10)
    disc((0,front+.227,.915),X,total+.14,.025,'steel',24)
    for s in SIGNS:
        bolt((s*(total/2),front+.227,.915),s*X,.041,'steel')
        disc((s*.216,front+.31,.643),Y,.514,.057,'satin',14)
    box((0,front+.126,.994),(.267,.176,.174), 'black',.025)
    disc((0,front+.124,1.112),Z,.09,.043,'satin',20)
    ring((0,front+.124,1.194),.041,.009,'alloy', Y,18)


def front_linkage():
    """Stowed front attachment, with the frontmost point at Y -2.893 m."""
    part('frontHitch')
    # The central casting has narrower shoulders than the side members.
    skin([[(s*x,y,z) for s,z in [(-1,.612),(-1,.878),(-.73,1.064),(.73,1.064),(1,.878),(1,.612)]]
          for x,y in [(.429,-2.095),(.436,-2.231),(.364,-2.371),(.253,-2.486)]], 'paint')
    box((0,-2.456,.776),(.484,.131,.41),'paint',.059,n=4)
    box((0,-2.528,.805),(.325,.074,.284),'rim',.032,n=4)
    disc((0,-2.555,.805),Y,.063,.137,'trim',40)
    disc((0,-2.593,.805),Y,.039,.094,'satin',36)
    disc((0,-2.615,.805),Y,.021,.074,'cast',28)
    disc((0,-2.632,.805),Y,.029,.042,'steel',14)
    ring((0,-2.603,.805),.098,.006,'alloy',Y,32)
    for k in range(6):
        a=k*TAU/6
        bolt((.116*cos(a),-2.591,.805+.116*sin(a)), -Y,.011,'steel')
    cylinder((-.468,-2.351,.682),(.468,-2.351,.682),.068,'paint',24)
    for s in SIGNS:
        x = .408*s
        outline = [(-2.317,.705),(-2.308,.632),(-2.399,.592),(-2.589,.704),
                   (-2.819,.894),(-2.854,.944),(-2.821,.972),(-2.74,.93),(-2.616,.827),
                   (-2.518,.812),(-2.486,.761),(-2.371,.727)]
        plate([(x,y,z) for y,z in outline],X*.091,'paint',.011)
        # The two quick hooks curve around the pins. Their turned inner lip
        # is a separate wear surface and the bottom of the slot stays open.
        ring((x,-2.785,1.014),.083,.025,'paint',n=36)
        p = (x,-2.785,1.014)
        ring(p,.057,.011,'satin',n=32)
        disc(p,X,.132,.045,'steel',28)
        for d in SIGNS:
            bolt((x+d*.064,-2.785,1.014),d*X,.026,'alloy')
        box((x,-2.711,1.073),(.092,.177,.043),'satin',.017,rot(x=-.244))
        bolt((x+s*.053,-2.686,1.079),s*X,.011,'steel')
        c = Vector((x*.916,-2.163,1.047))
        e = Vector((x,-2.591,.779))
        cylinder(c,e,.03,'light',22)
        cylinder(c,c.lerp(e,.659),.058,'paint',22)
        cylinder(c.lerp(e,.641),c.lerp(e,.691),.063,'satin',22)
        for a in (c,e,Vector((x,-2.347,.685))):
            disc(a,X,.148,.064,'paint',20)
            bolt(a+X*s*.077,s*X,.039,'satin')
        for j in range(2):
            u = x*(.619-.157*j)
            tubing([(x*.89,-2.362,.961),(u,-2.304,1.081),(u,-2.415,1.091),
                    (u,-2.437,1.015)],.011,'rubber',8)
            disc((u,-2.439,1.003),Z,.047,.022,'steel',10)
            disc((u,-2.467,.996),Y,.069,.021,'blue' if j else 'red',12)
        # Pivot brackets, wear plates and the return tube of the front lift.
        profile = [(-2.198,.734),(-2.21,.687),(-2.408,.671),(-2.379,.94),
                   (-2.302,1.018),(-2.246,1.064),(-2.198,1.021)]
        plate([(s*.426,y,z) for y,z in profile],X*.037,'paint',.006,2)
        for j in range(3):
            bolt((s*.447,-2.263,.776+j*.074),s*X,.015,'steel')
        tubing([(s*.246,-2.431,.846),(s*.305,-2.369,.866),(s*.352,-2.393,.98),
                (s*.391,-2.343,1.071),(s*.385,-2.067,1.084)],.015,'satin',9)
        for x0 in (-.035,.035):
            a=Vector((s*.34+x0,-2.356,1.031))
            b=Vector((s*.301+x0,-2.313,1.167))
            tubing([a,b, (s*.186+x0,-2.173,1.178)],.011,'rubber',9)
            disc(a,Z,.064,.018,'steel',10)
        for h in (.704,.833,.971):
            bolt((s*.207,-2.518,h),-Y,.018,'steel')
        for j in range(4):
            bolt((s*.397,-2.158+.069*j,1.001),s*X,.014,'steel')
    tubing([(-.409,-2.691,.863),(-.303,-2.71,.791),(.303,-2.71,.791),
            (.409,-2.691,.863)],.029,'paint',12)
    # Top link and hydraulic line.
    cylinder((0,-2.23,1.005),(0,-2.414,1.504),.041,'paint')
    cylinder((0,-2.414,1.504),(0,-2.487,1.717),.023,'alloy')
    ring((0,-2.497,1.746),.05,.017,'satin',n=28)
    disc((0,-2.387,1.422),Vector((0,-.36,1)),.066,.051,'satin',10)
    tubing([(.059,-2.299,1.044),(.077,-2.356,1.28),(.039,-2.393,1.348)],.009,'black',8)


def tractor(wheelbase=2.8, rear_radius=.963, front_radius=.739, wheel_track=1.904,
            style=0, mr47=False, length=None, front_track=None, fender=None):
    rear, front = wheelbase/2, -wheelbase/2
    kind = 'a2' if mr47 else ('a1','b2','a3')[style]
    deck(kind,rear)
    if mr47:
        front_linkage()
        part("frame")
    else:
        weights(rear,length,kind)
    running_gear(front,rear,front_radius,rear_radius,front_track or wheel_track*.978,
                 wheel_track, fender or (.836 if mr47 else .644),kind)
    hood(kind)
    exhaust(kind)
    if mr47:
        cab(.754,1.185,1.83,1.407,1.584,kind=kind)
    elif kind == 'a1':
        cab(.765,1.18,1.786,1.465,1.605,'paint',kind)
    elif kind == 'a3':
        cab(.736,1.207,1.829,1.59,1.842,'shell',kind)
    else:
        cab(.717,1.221,1.815,1.424,1.526,'shell',kind)
    rear_linkage(rear, kind)
    if geometry.FINE:
        from hall_precision import internals
        internals(rear)
