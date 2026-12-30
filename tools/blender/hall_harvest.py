"""Open-platform rice combine and enclosed dry-grain combine.

The nominal knife width is independent of the divider envelope. C1 has a
2.02 m cut and rubber tracks. C3 has a 2.75 m cut and a 1.805 m drive track.
The primary dimensions are constrained. Secondary hardware is illustrative.
"""

import math

from mathutils import Vector

from hall_cabin import cab, projector
from hall_geometry import (PI, SIGNS, TAU, X, Y, Z, bolt, box, cos, cylinder,
                           disc, lettering, part, plate, ring, rot, sin, skin, tubing)
from hall_vehicle import tire


def crawler():
    """A continuous belt with a separate drive wheel, idler and bottom rollers."""
    part('tracks')
    front, back, z = -.595, 1.294, .389
    for s in SIGNS:
        x = s*.754
        box((x,.357,.39),(.278,2.094,.204),'cast',.037)
        # Follow the two axles round with stepped rubber teeth on both runs.
        sections = []
        for cy,side in [(front,-1),(back,1)]:
            for j in range(27):
                a=(j/26)*PI + (.0 if side<0 else PI)
                normal = Z*cos(a)-Y*sin(a)
                c = Vector((x,cy,z))
                sections.append([c+X*dx+normal*r for dx,r in
                                 [(-.215,.308),(-.226,.321),(-.225,.349),
                                  (-.212,.358),(.212,.358),(.225,.349),(.226,.321),(.215,.308)]])
        skin(sections+[sections[0]],'rubber')
        def bar(y,a):
            c=Vector((x,y,z))
            r=rot(x=a)
            for side in SIGNS:
                offset = side*.109
                mid = c+r@Vector((offset,side*.015,.371))
                box(mid,(.219,.066,.036),'lug',.005,r@rot(z=.144*side),2)
            box(c+r@Vector((0,0,.299)),(.082,.047,.045),'black',.008,r,1)
        for j in range(21):
            y=front+(back-front)*(j+.5)/21
            bar(y,0)
            bar(y,PI)
        for cy,k in [(front,0),(back,PI)]:
            for j in range(12):
                bar(cy,k+PI*(j+.5)/12)
        # The front and rear wheel hubs have different rims and gearing.
        for cy in (front, back):
            c=Vector((x,cy,z))
            disc(c,X,.337,.304,'axle',48)
            disc(c+s*.174*X,X,.033,.263,'satin',40)
            disc(c+s*.196*X,X,.038,.235,'black',40)
            ring(c+s*.207*X,.219,.009,'alloy',X,48)
            disc(c+s*.213*X,X,.059,.123,'rim',32)
            disc(c+s*.245*X,X,.025,.08,'satin',24)
            for j in range(8):
                a=j*TAU/8
                u=Y*cos(a)+Z*sin(a)
                bolt(c+X*(s*.238)+u*.097,X*s,.014,'steel')
                if cy==front:
                    disc(c+X*(s*.212)+u*.175,X,.021,.034,'shadow',16)
        for j in range(5):
            cy = -.215+j*.278
            k=Vector((x,cy,.216))
            disc(k,X,.326,.134,'seal',24)
            for side in SIGNS:
                disc(k+X*(.166*side),X,.047,.111,'steel',24)
                disc(k+X*(.191*side),X,.027,.088,'satin',24)
                disc(k+X*(.209*side),X,.036,.044,'axle',16)
                bolt(k+X*(.229*side),X*side,.023,'steel')
            cylinder(k+X*s*.168,k+Vector((s*.147,.146,.184)),.038,'axle')
        for cy in (-.1,.362,.876):
            disc((x,cy,.585),X,.307,.102,'satin',28)
            disc((x+s*.179,cy,.585),X,.043,.069,'axle',22)
            bolt((x+s*.204,cy,.585),X*s,.021,'steel')
        box((x,.38,.834),(.547,2.549,.063),'black',.022)
        box((x+s*.252,.378,.844),(.048,2.509,.095),'paint',.014)


def elevator(tracked):
    """Pivoting discharge spout, telescoping tube, hose and retaining yoke."""
    part('auger')
    x,y,z,r=(-1.041,1.522,2.525,.092) if tracked else (-1.17,1.441,3.011,.132)
    color='shell'
    end=-1.502 if tracked else -2.17
    base=Vector((x,y,1.125))
    elbow=Vector((x,y,z))
    nozzle=Vector((x,end,z+.033))
    axis=(nozzle-elbow).normalized()
    cylinder(base,elbow,r*1.294,color,36)
    for h in (1.281,1.549,z-.282):
        disc((x,y,h),Z,.047,r*1.414,'satin',24)
    for h in (1.28,z-.31):
        box((x*.9,y,h),(.235,.174,.11),'paint',.009)
    box(elbow,(r*2.61,r*2.72,r*2.44),color,.067,n=5)
    disc(elbow,X,r*2.741,r*.79,'satin',24)
    cylinder(elbow,nozzle,r,color,40)
    for t in (.093,.35,.675,.9):
        a=elbow.lerp(nozzle,t)
        disc(a,axis,.049,r*1.066,'satin',36)
        disc(a,axis,.028,r*1.119,color,32)
        bolt(a-X*r*1.08,-X,.012,'steel')
    cylinder(elbow+X*r, nozzle+X*r, .012,'satin',10)
    tube=[nozzle+Y*.059,nozzle-Y*.115,nozzle-Y*.213-Z*.137,nozzle-Y*.249-Z*.327]
    tubing(tube,r*1.125,'black',26)
    for j in range(4):
        spot=tube[2].lerp(tube[3],j*.24)
        disc(spot,tube[3]-tube[2],.015,r*1.152,'rubber',22)
    disc(tube[-1],tube[3]-tube[2],.014,r*1.048,'shadow',30)
    box((x,-.762,z-r-.027),(.26,.08,.048),'satin',.018)
    tubing([(x,-.763,z-r), (x,-.763,z-.262), (x*.824,-.762,z-.315)],.026,'steel')
    tubing([base+Z*.112,base+Vector((-.119,.091,.371)),
            elbow-Y*.211-Z*.16, elbow-Y*.432-Z*.134],.015,'seal',10)


def cutter(cut, width, front, tracked):
    """Header sheet metal, knife, two helical flights, reel and lift hardware."""
    part('header')
    h=.321 if tracked else .389
    y=front+1.044
    ry=y-.359
    rz=1.032 if tracked else 1.244
    arm=.345 if tracked else .412
    # Tapered feeder house behind the intake and two hydraulic cylinders.
    length=-.744-y
    box((0,y+.486+length*.36,h+.397),(1.018,length*.81,.381),'axle',.034,rot(x=.194))
    for s in SIGNS:
        box((s*.528,y+.272+length*.433,h+.429),(.075,length*.859,.402),'cast',.015,rot(x=.194))
        cylinder((s*.585,-.86,h+.59),(s*.585,y+.461,h+.032),.048,'satin')
        cylinder((s*.585,-.86,h+.59),(s*.585,y+.855,h+.185),.069,'axle')
    box((0,y+.048,h-.047),(cut+.179,1.093,.136),'paint',.032)
    box((0,y+.471,h+.253),(cut+.134,.127,.643),'paint',.029)
    box((0,y+.479,h+.589),(cut+.178,.156,.07),'black',.026)
    box((0,y-.496,h+.02),(cut,.105,.059),'satin',.009)
    # Triangular sickle sections and hold-down clips span exactly the cut.
    count=round(cut/.069)
    pitch=cut/count
    for i in range(count):
        x=(i+.5)*pitch-cut/2
        plate([(x+dx*pitch,y+dy,h+dz) for dx,dy,dz in [(-.5,-.494,.048),
              (-.468,-.57,.035),(-.077,-.756,.008),(.077,-.756,.008),
              (.468,-.57,.035),(.5,-.494,.048)]],Z*.012,'light')
        if i%2==0:
            box((x,y-.536,h+.072),(.038,.143,.041),'cast',.009,n=2)
            bolt((x,y-.493,h+.092),Z,.01,'steel')
    # A pair of screw flights moving grain towards the centre fingers.
    core=Vector((0,y+.143,h+.274))
    disc(core,X,cut+.117,.136,'satin',44)
    for s in SIGNS:
        rows=[]
        for j in range(127):
            t=j/126
            a=t*(cut*.69)*TAU
            c=core+X*s*(.156+t*(cut*.493-.156))
            u=Y*sin(a)+Z*cos(a)
            rows.append([c+X*dx+u*l for dx,l in [(-.009,.128),(-.009,.224),(.009,.224),(.009,.128)]])
        skin(rows,'steel')
        for j in range(6):
            u=Y*sin(j*PI/3)+Z*cos(j*PI/3)
            a=core+X*s*.101
            cylinder(a+u*.114,a+u*.226,.011,'alloy',8)

        # Divider point and folded side cheek. Only the two guide ribs reach
        # the full outside envelope, beyond the cutting width.
        x=s*(width*.5-.095)
        profile=[(-.576,-.042),(-.58,.133),(-.302,.317),(.028,.467),(.418,.611),(.56,.577),
                 (.605,.368),(.556,.071),(.477,-.051),(-.287,-.105)]
        plate([(x,y+dy,h+dz) for dy,dz in profile],X*.121,'paint',.021)
        tip=Vector((x,front,h-.004))
        rows=[]
        for dy,w,dz,r in [(0,.006,.0,.009),(.119,.026,.012,.027),(.496,.081,.067,.083),
                          (.727,.094,.121,.14),(.879,.072,.167,.12)]:
            rows.append([tip+Vector((a*w,dy,dz+b*r)) for a,b in
                         [(-1,-.812),(-.663,.228),(.019,1.),(.732,.351),(1,-.92)]])
        skin(rows,'paint')
        tubing([tip+Y*.031+Z*.015,tip+Y*.414+Z*.091,tip+Y*.867+Z*.319],.014,'satin',9)
        box((x+s*.047,y+.014,h+.106),(.096,.611,.067),'paint',.013)
        for j in range(7):
            bolt((x+s*.068,y-.34+j*.124,h+.219+j*.031),s*X,.012,'steel')
        # Radial arm, its bearing cover and parallel cylinder.
        a=Vector((x-s*.024,y+.409,h+.491))
        b=Vector((x-s*.053,ry,rz))
        cylinder(a,b,.036,'black',14)
        cylinder(a-Z*.164,a.lerp(b,.661),.029,'satin',16)
        cylinder(a-Z*.164,a.lerp(b,.396)-Z*.069,.042,'axle',16)
        disc(b,X,.122,.089,'cast',24)
        disc(b+s*X*.067,X,.019,.067,'paint',22)
        bolt(b+s*X*.076,s*X,.024,'alloy')
        tubing([(x-s*.051,y+.456,h+.294),a+Z*.035,a.lerp(b,.65)+Z*.063,b+Z*.037],
               .014,'rubber',9)
        disc(core+X*x,X,.129,.117,'paint',28)
        disc(core+X*(x+s*.067),X,.033,.074,'satin',18)

    part('reel')
    hub=Vector((0,ry,rz))
    disc(hub,X,cut+.122,.064,'axle',28)
    for j in range(6):
        a=(j+.38)*PI/3
        u=Y*sin(a)+Z*cos(a)
        tangent=Y*cos(a)-Z*sin(a)
        bar=hub+u*arm
        disc(bar,X,cut+.052,.019,'black',14)
        for k in (-1.,-.333,.333,1.):
            c=hub+X*(cut*.489*k)
            plate([c+v*u+dx*tangent for v,dx in [(0,-.039),(.111,-.026),(arm,-.012),
                  (arm,.014),(.099,.027),(0,.046)]],X*.016,'axle')
            disc(c+u*arm,X,.034,.032,'satin',12)
            if j==0:
                disc(c,X,.047,.107,'cast',24)
                ring(c,.298 if tracked else .348,.008,'black',X,36)
        for i in range(round(cut/.094)):
            x=-cut/2+.048+i*.094
            c=bar+X*x
            disc(c,X,.033,.027,'satin',9)
            tubing([c,c-Y*.037-Z*.122,c-Y*.064-Z*.171],.006,'black',6,2)
    # Keep the ends of the eccentric rod visible at both sides of the reel.
    for s in SIGNS:
        p=hub+X*s*(cut*.5+.023)
        ring(p,arm,.014,'axle',X,36)
        disc(p,X,.083,.108,'cast',22)
        disc(p+X*s*.04,X,.035,.069,'rim',22)
        bolt(p+X*s*.061,s*X,.02,'satin')

def platform():
    """Open operator station with shaded instruments, twin sticks and lever gate."""
    part('cab')
    x,y=.507,-.879
    box((x,y,.943),(1.044,1.169,.166),'axle',.049)
    box((x,y,1.033),(.975,1.096,.074),'vinyl',.021)
    # Rolled front corners of the enamel instrument cowling.
    plate([(x+dx,-1.391,h) for dx,h in [(-.477,.968),(.486,.968),(.486,1.465),
          (.389,1.606),(.291,1.66),(-.392,1.639),(-.482,1.543)]],Y*.212,'shell',.052,4)
    box((x,-1.403,1.609),(.811,.241,.093),'black',.041,rot(x=-.091))
    box((x,-1.31,1.636),(.459,.149,.041),'screen',.018,rot(x=-.27))
    box((x,-1.508,1.299),(.898,.043,.298),'paint',.021)
    for j in range(6):
        box((x,-1.537,1.193+j*.038),(.508,.021,.021),'mesh',.007,n=1)
    for s in SIGNS:
        projector((x+s*.357,-1.526,1.39),(s*.165,-1,-.065),.058)
        disc((x+s*.439,-1.522,1.522),Y,.039,.031,'amber',16)
    for j in range(4):
        box((x,-.515,1.106+j*.051),(.424,.397,.065),'rubber',.019)
    box((x,-.535,1.381),(.518,.457,.135),'black',.061,n=5)
    box((x,-.343,1.597),(.506,.143,.481),'vinyl',.067,rot(x=-.14),5)
    for j in range(4):
        box((x,-.416+j*.009,1.532+.073*j),(.396,.044,.077),'black',.012)
    for s in SIGNS:
        dx=x+s*.377
        # Cantilever canopy brackets and outer safety rail.
        post=[(dx,-.446,1.023),(dx,-.277,1.979),(dx,-.211,2.674),(dx,-1.152,2.675)]
        tubing(post,.032,'axle',14)
        cylinder((dx,-.238,2.274),(dx,-.688,2.67),.021,'steel',12)
        box((dx,-.495,1.424),(.155,.714,.125),'black',.043)
        for j in range(4):
            box((dx,-.661+.076*j,1.502),(.076,.039,.03),'satin',.009)
        a=Vector((dx,-.857,1.334))
        b=Vector((dx+s*.012,-1.01,1.734 if s>0 else 1.621))
        cylinder(a,b,.014,'alloy',12)
        disc(b,Z,.124,.033,'black',16)
        disc(b+Z*.059,Z,.021,.031,'amber' if s<0 else 'red',16)
        box((x+s*.145,-1.054,1.116),(.153,.24,.041),'seal',.013,rot(x=-.23))
        for i in range(4):
            box((x+s*.145,-1.141+.048*i,1.164-.011*i),(.121,.017,.009),'satin')
    tubing([(1.028,-1.466,1.204),(1.061,-1.469,1.817),(1.065,-1.282,1.914),
            (1.063,-1.117,1.885),(1.031,-1.065,1.039)],.02,'alloy',12)
    tubing([(.963,-.231,1.594),(1.063,-.329,2.085),(1.071,-.163,2.127)],.022,'black')
    box((1.038,-.181,2.153),(.136,.098,.246),'black',.034)
    box((1.038,-.125,2.153),(.119,.022,.211),'mirror',.009)
    # Thin orange canopy with a genuine turned edge and an exposed underside.
    rows=[]
    for dy,drop in ((-.881,.057),(-.839,.024),(-.634,.009),(-.24,.0),(.123,.0),(.512,.012),
                    (.684,.034),(.705,.067)):
        rows.append([(x+dx,y+dy,2.8-drop-dz) for dx,dz in
                     [(-.568,.069),(-.541,.036),(-.46,.019),(0,0),(.46,.019),
                      (.541,.036),(.568,.069),(.562,.092),(0,.042),(-.562,.092)]])
    skin(rows,'paint')
    for s in SIGNS:
        dx=x+s*.413
        box((dx,y-.816,2.624),(.146,.195,.105),'black',.038,n=4)
        projector((dx,y-.919,2.619),(s*.261,-1,-.221),.055,'lamp',False)
        box((dx,y-.029,2.696),(.059,1.264,.042),'black',.018)


def side_panel(s, x, lo, hi, z, height, label, tracked=False):
    """Stamped side covers: latches, removable screen and recessed band."""
    cy=(lo+hi)*.5
    dy=hi-lo
    shoulder=([(lo,z+.138),(lo+.123,z),(hi-.137,z),(hi,z+.132),
               (hi,z+height-.088),(hi-.09,z+height),(lo+.13,z+height),(lo,z+height-.125)])
    plate([(x*s,y,h) for y,h in shoulder],X*.105,'paint',.028,3)
    box((s*(x+.049),cy,z+height*.59),(.019,dy-.186,.153),'shell',.008)
    box((s*(x+.052),cy,z+height*.454),(.022,dy-.191,.029),'black',.007)
    def at(u,v,h):
        return (s*(x+.061+h),cy-.191*dy+s*u,z+height*.593+v)
    lettering(label,at,min(dy*.384,.751),.089,.003,'black')
    # Lower louvres, upper catch handles and a side marker.
    box((s*(x+.053),cy+.048,z+height*.236),(.018,dy*.688,height*.279),'shadow',.008)
    for j in range(23):
        box((s*(x+.064),cy+.049+dy*.029*(j-11),z+height*.232),
            (.023,.036,height*.231),'mesh',.004,rot(x=-.176),1)
    for j in SIGNS:
        y=cy+j*dy*.367
        box((s*(x+.059),y,z+height-.104),(.022,.159,.069),'seal',.009)
        box((s*(x+.078),y,z+height-.089),(.029,.119,.024),'satin',.009)
        bolt((s*(x+.061),y,z+.104),s*X,.012,'satin')
    for j in range(3):
        box((s*(x+.062),hi-.299-.097*j,z+height*.591),(.011,.046,.128),
            'red' if tracked else 'amber',.003,rot(x=-.33),1)
    box((s*(x+.063),hi-.116,z+.131),(.035,.124,.061),'amber',.017)


def access_steps(tracked):
    part('frame')
    # Fit a shallow tread between the tracked undercarriage and header.
    # On the wheeled chassis, clear the leading edge of the tyre entirely.
    outer, y0, width, run = (1.201, -1.017, .193, .324) if tracked else (1.487, -1.732, .244, .457)
    count=3 if tracked else 5
    for i in range(count):
        z=.339+.239*i
        x=outer-width*.5-.021-(.007 if tracked else .023)*i
        for j in range(4):
            box((x+width*.243*(j-1.5),y0,z),(.034,run,.042),'satin',.007,n=2)
        for j in SIGNS:
            y=y0+j*run*.503
            box((x,y,z),(width,.041,.078),'paint',.011)
            bolt((x+width*.514,y,z),X,.014,'steel')
        box((x+width*.458,y0,z),(.027,run,.046),'alloy',.006)
        for j in range(7):
            box((x+width*.432,y0+(j-3)*run*.122,z+.027),(.041,.027,.015),'satin',.003,n=1)
    for s in SIGNS:
        z=1.438 if tracked else 2.083
        y=y0+s*run*.503
        dx = outer-.129
        tubing([(outer-.113,y,.291),(dx-.052,y,z-.367),(dx-.106,y,z),
                (dx-.211,y,z+.046),(.842,y,z-.119)],.022,'steel',12)
        if not tracked:
            cylinder((dx-.09,y,z-.414),(dx-.206,y,z-.117),.02,'paint',10)


def tank(tracked):
    part('bin')
    x=(-.359 if tracked else .0)
    y=.572 if tracked else .481
    h=2.456 if tracked else 3.44
    w=.601 if tracked else .978
    d=.893 if tracked else .994
    edge=.058 if tracked else .151
    # Folded hopper with an open rim, sloping returns and a deep inner well.
    def corners(k,z):
        return [(x+w*u*k,y+d*v*k,h+z) for u,v in
                [(-1,-.893),(-.872,-1),(.882,-1),(1,-.891),
                 (1,.894),(.884,1),(-.883,1),(-1,.892)]]
    coat='shell' if tracked else 'axle'
    skin([corners(.78,-.88),corners(.824,-.592),corners(.961,-.182),
          corners(1,-.052), corners(1,-.008),corners(.952,-.008),
          corners(.914,-.216),corners(.798,-.579)],coat,False)
    box((x,y,h-.569),(w*1.568,d*1.578,.024),'shadow',.007)
    disc((x,y,h-.411),Y,1.432*d,.089,'satin',18)
    for s in SIGNS:
        box((x+w*s,y,h-.021),(.047,2*d-.087,.042),'satin',.011)
        box((x,y+s*d,h-.021),(2*w-.127,.051,.042),'satin',.011)
        for j in SIGNS:
            tubing([(x+s*w*.865,y+j*d*.73,h-.498),
                    (x+s*w*.998,y+j*d*.88,h-.05)],.017,'satin',10)
        if tracked:
            box((x+.614*s,y,h-.261),(.076,1.649,.498),'shell',.029)
            box((x+.654*s,y,h-.223),(.009,1.521,.086),'paint',.003)
        else:
            box((x+.944*s,y,h-.421),(.053,1.779,.161),'shell',.025,rot(y=s*edge))
            for v in (-.884,-.177,.76):
                cylinder((x+s*.859,y+v-.076,h-.666),
                         (x+s*.977,y+v,h-.065),.021,'satin',12)

def bodywork(tracked, end):
    part('body')
    w=.914 if tracked else 1.066
    z=.813 if tracked else 1.104
    h=1.124 if tracked else 1.554
    y=(end-.217-.347)*.5
    length=end-.217+.347
    box((0,y,z+.452),(w*2-.057,length,.91),'axle',.086)
    box((0,y,z+h-.49),(w*2,.983*length,.978),'shell',.078,n=5)
    # Engine bay is offset alongside the open platform on the crawler.
    if tracked:
        box((-.517,-.913,1.406),(.998,1.316,1.07),'shell',.091,n=5)
        box((-.513,-1.485,1.734),(.944,.223,.425),'paint',.056)
        box((-.553,-1.608,1.718),(.698,.029,.255),'mesh',.012)
        for j in range(8):
            box((-.562,-1.627,1.62+j*.028),(.66,.019,.011),'axle',.005,n=1)
        for j in range(3):
            box((-.555,-.878+j*.171,1.937),(.698,.033,.028),'shell',.009)
        box((.628,.857,2.039),(.616,1.938,.382),'shell',.069)
        box((.583,.753,2.211),(.621,.976,.108),'paint',.04)
    else:
        box((0,-.814,1.601),(1.842,1.146,.319),'paint',.066)
        box((0,y,z+.158),(w*2+.123,length,.341),'paint',.074)
    for s in SIGNS:
        x=w+.035
        panel_lo=-.267 if tracked else -.621
        side_panel(s,x,panel_lo,end-.213,z+.168,h-.187,'PRO688Q' if tracked else 'GE80-H',tracked)
        if tracked and s<0:
            box((-1.027,-.878,1.574),(.048,1.207,.243),'paint',.014)
        # Radiator grille with separate folded blisters on the engine deck.
        start=end-1.219
        high=z+h+.095
        box((s*(w-.073),start+.501,high),(.184,.988,.293),'shell',.033)
        box((s*w,start+.493,high),(.073,.894,.241),'black',.017)
        for i in range(18):
            box((s*(w+.039),start+.088+i*.048,high),(.024,.026,.225),'mesh',.005,rot(x=.104),1)
        if not tracked:
            box((s*(w-.038),-.738,1.946),(.156,.398,.721),'shell',.064)
            tubing([(s*.817,-1.914,1.711),(s*1.173,-1.822,1.974),
                    (s*1.168,-1.007,1.976),(s*1.044,-.761,1.833)],.018,'alloy',10)

    # Perforated rear shield, straw discharge and hazard reflectors.
    box((0,end-.181,z+h*.513),(1.783,.199,h*.929),'paint',.053)
    box((0,end-.071,z+h*.562),(1.602,.049,h*.644),'black',.022)
    for j in range(13):
        box((0,end-.034,z+h*(.292+j*.045)),(1.449,.057,.027),'satin',.009,rot(x=.11),2)
    for s in SIGNS:
        x=.817*s
        box((x,end-.044,z+.24),(.238,.088,.086),'seal',.017)
        box((x,end-.022,z+.24),(.173,.044,.062),'red',.014)
        for k in range(3):
            box((s*(.523+.071*k),end-.085,z+h*.928),(.048,.019,.089),'decal',.003,rot(y=-.25*s))
        box((s*.489,end-.172,z-.093),(.755,.258,.227),'rubber',.017,rot(x=.145))
        box((s*.501,end-.231,z-.198),(.749,.043,.22),'black',.008)
    box((0,end-.142,z+.052),(1.889,.284,.105),'paint',.024)


def combine(tracked=False):
    front, end = (-2.86,2.33) if tracked else (-3.93,2.87)
    part('frame')
    if tracked:
        box((0,.345,.556),(1.281,2.398,.594),'axle',.079)
        crawler()
        platform()
    else:
        box((0,.411,.891),(1.388,4.157,.462),'axle',.073)
        for key, y, r, width, gauge in [('front',-.855,.708,.549,1.805),('rear',1.913,.452,.371,1.946)]:
            part(key)
            disc((0,y,r),X,gauge,.127,'cast',32)
            disc((0,y,r),X,.544,.242,'axle',24)
            for s in SIGNS:
                x=s*gauge*.5
                tire((x,y,r),r,width,s,lugs=20 if key=='front' else 16,detailed=True)
                disc((x*.663,y,r),X,.184,.171,'satin',24)
            if key=='rear':
                cylinder((-.943,y-.147,r-.082),(.942,y-.158,r-.089),.037,'steel')
        # This chassis carries a closed cab with a sloping panorama screen.
        part('frame')
        box((0,-1.26,1.568),(2.042,1.498,.189),'axle',.041)
        cab(-1.248,1.616,1.744,1.657,1.499,'shell')
    access_steps(tracked)
    bodywork(tracked,end)
    tank(tracked)
    elevator(tracked)
    cutter(2.02 if tracked else 2.75,2.42 if tracked else 3.08,front,tracked)
