"""Shared illustrative power pack for the workshop and the high-detail exhibit."""
from mathutils import Vector

from hall_geometry import (SIGNS, TAU, X, Y, Z, bolt, box, cos, disc, part,
                           ring, rot, sin, tubing)


def power_unit():
    # Detailed static envelope for the catalogue and downloads. During
    # engine playback the workshop continues to mount its own mechanism.
    part('engine')
    box((0,-1.062,1.392),(.546,1.155,.574),'axle',.047)
    box((0,-1.012,1.063),(.472,1.044,.21),'black',.062)
    box((0,-1.073,1.687),(.582,1.206,.106),'satin',.016)
    for j in range(6):
        y = -.584-j*.192
        box((0,y,1.779),(.424,.184,.107),'cast',.028)
        box((0,y,1.833),(.22,.161,.015),'satin',.005)
        for s in SIGNS:
            bolt((s*.182,y,1.832),Z,.014)
            box((s*.268,y,1.361),(.052,.145,.364),'cast',.019)
            tubing([(s*.252,y,1.603),(s*.308,y,1.559),
                    (s*.321,y,1.403),(s*.316,y+.095,1.372)],.036,'satin')
    for s in SIGNS:
        disc((s*.322,-1.123,1.366),Y,1.057,.055,'darkChrome',24)
        for z in (1.146,1.578):
            for j in range(8):
                bolt((s*.281,-.536-j*.149,z),X*s,.012)
    disc((.292,-1.251,1.22),Z,.277,.081,'shell')
    disc((.292,-1.251,1.335),Z,.041,.086,'steel')
    disc((-.313,-1.502,1.528),Y,.215,.129,'satin')
    ring((-.313,-1.613,1.528),.118,.042,'alloy',Y)
    disc((0,-1.67,1.291),Y,.082,.152,'black')
    disc((0,-1.714,1.291),Y,.028,.123,'satin')
    bolt((0,-1.739,1.291),-Y,.029)
    # Replace the opaque bonnet filler with fins, tanks and a fan.
    part('radiator')
    box((0,-2.006,1.43),(.708,.133,.673),'mesh',.024)
    for i in range(29):
        box((-.326+i*.0233,-2.074,1.42),(.007,.018,.602),'steel')
    for z in (1.11,1.765):
        box((0,-2.024,z),(.766,.193,.094),'black',.028)
    disc((.23,-2.024,1.835),Z,.06,.042,'steel')
    disc((.23,-2.024,1.872),Z,.026,.059,'ochre',12)
    for s in SIGNS:
        box((s*.353,-2.012,1.428),(.041,.169,.646),'satin',.012)
        for j in range(4):
            bolt((s*.347,-2.099,1.211+j*.145),-Y,.011)
    center = Vector((0,-1.863,1.433))
    ring(center,.311,.026,'vinyl',Y,48)
    disc(center,Y,.166,.083,'satin',22)
    for i in range(9):
        a = TAU*i/9
        radial = X*cos(a)+Z*sin(a)
        box(center+radial*.172,(.247,.031,.092),'black',.014,rot(.29,-a,.09))
    tubing([(.313,-1.952,1.76),(.31,-1.806,1.742),(.263,-1.677,1.626)],.041,'rubber')
