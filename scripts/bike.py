# Własny model motocykla żużlowego, budowany od zera w Blenderze -> public/models/bike.glb.
# Uruchomienie: blender -b --factory-startup --python scripts/bike.py [-- --preview katalog]
#
# Współrzędne w tym pliku są takie jak w grze: +x przód, +y góra, +z prawa strona.
# Części (body, rearWheel, front z frontWheel) i nazwy materiałów są umową z src/render/bikeModel.ts.
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
V = Vector

# promienie opon; przednie koło jest większe i wąskie, tylne mniejsze i grube
FRONT_R, REAR_R = 0.362, 0.340
REAR = V((-0.647, REAR_R, 0))
FRONT = V((0.687, FRONT_R, 0))
PIVOT = V((0.430, 0.869, 0))  # oś skrętu: główka ramy
Z = V((0, 0, 1))


def blender(p):
    """Układ gry -> układ Blendera (eksporter glTF zamienia go z powrotem)."""
    return V((p[0], -p[2], p[1]))


# nazwa: (kolor liniowy, metaliczność, szorstkość)
MATERIALS = {
    'tyre': ((0.030, 0.029, 0.028), 0.0, 0.95),
    'rim': ((0.38, 0.385, 0.40), 0.95, 0.38),
    'chrome': ((0.62, 0.62, 0.64), 1.0, 0.2),
    'alloy': ((0.32, 0.32, 0.33), 0.85, 0.45),
    'engine': ((0.11, 0.11, 0.115), 0.7, 0.5),
    'black': ((0.018, 0.018, 0.019), 0.0, 0.6),
    'exhaust': ((0.60, 0.58, 0.55), 1.0, 0.3),
    'frame': ((0.34, 0.345, 0.36), 1.0, 0.33),
    # gra nakłada tu malowanie zawodnika
    'tank': ((0.01, 0.06, 0.55), 0.2, 0.3),
}


class Part:
    """Siatka jednej części gry, składana z zamkniętych brył."""

    def __init__(self, name, origin=(0, 0, 0)):
        self.name, self.origin = name, V(origin)
        self.verts, self.faces, self.mats = [], [], []

    def add(self, verts, faces, mat):
        base = len(self.verts)
        self.verts += [V(v) - self.origin for v in verts]
        self.faces += [[base + i for i in f] for f in faces]
        self.mats += [mat] * len(faces)

    def loft(self, rings, mat, closed=False):
        """Łączy kolejne pierścienie o tej samej liczbie punktów."""
        n, m = len(rings[0]), len(rings)
        verts = [p for ring in rings for p in ring]
        faces = []
        for i in range(m if closed else m - 1):
            a, b = i * n, (i + 1) % m * n
            faces += [[a + j, a + (j + 1) % n, b + (j + 1) % n, b + j] for j in range(n)]
        if not closed:
            faces += [list(range(n))[::-1], list(range((m - 1) * n, m * n))]
        self.add(verts, faces, mat)

    def tube(self, path, radius, mat, sides=10):
        """Rura po łamanej; radius to liczba albo lista po jednej na punkt."""
        path = [V(p) for p in path]
        radii = radius if isinstance(radius, list) else [radius] * len(path)
        rings, normal = [], None
        for i, p in enumerate(path):
            t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            if normal is None:
                normal = t.orthogonal()
            normal = (normal - t * normal.dot(t)).normalized()
            side = t.cross(normal)
            rings.append([p + (normal * math.cos(a) + side * math.sin(a)) * radii[i]
                          for a in (2 * math.pi * k / sides for k in range(sides))])
        self.loft(rings, mat)

    def revolve(self, centre, profile, mat, steps=48, axis=Z):
        """Bryła obrotowa: profile to zamknięty obrys z punktów (promień, odsunięcie wzdłuż osi)."""
        axis = V(axis).normalized()
        u = axis.orthogonal().normalized()
        w = axis.cross(u)
        rings = []
        for k in range(steps):
            a = 2 * math.pi * k / steps
            d = u * math.cos(a) + w * math.sin(a)
            rings.append([V(centre) + d * r + axis * h for r, h in profile])
        self.loft(rings, mat, closed=True)

    def disc(self, centre, radius, depth, mat, steps=24, axis=Z):
        h = depth / 2
        self.revolve(centre, [(0.004, -h), (radius, -h), (radius, h), (0.004, h)], mat, steps, axis)

    def slab(self, outline, z0, z1, mat):
        """Płaska bryła o obrysie w płaszczyźnie xy, od z0 do z1."""
        self.loft([[V((x, y, z)) for x, y in outline] for z in (z0, z1)], mat)

    def pill(self, sections, mat, sides=16, power=2.6):
        """Obła bryła wzdłuż x; sections to (x, środek y, połowa wysokości, połowa szerokości)."""
        e = 2 / power
        rings = []
        for x, y, hy, hz in sections:
            ring = []
            for k in range(sides):
                c, s = math.cos(2 * math.pi * k / sides), math.sin(2 * math.pi * k / sides)
                ring.append(V((x, y + math.copysign(abs(c) ** e, c) * hy, math.copysign(abs(s) ** e, s) * hz)))
            rings.append(ring)
        self.loft(rings, mat)

    def fender(self, centre, radius, start, end, width, drop, mat, steps=20, thick=0.008):
        """Błotnik: łuk nad kołem, w przekroju wygięty na boki w dół; kąty w stopniach od osi +x."""
        cross = [-1, -0.75, -0.4, 0, 0.4, 0.75, 1]
        rings = []
        for i in range(steps + 1):
            a = math.radians(start + (end - start) * i / steps)
            d = V((math.cos(a), math.sin(a), 0))
            outer = [V(centre) + d * (radius - drop * s * s) + Z * (s * width / 2) for s in cross]
            inner = [p - d * thick for p in outer]
            rings.append(outer + inner[::-1])
        self.loft(rings, mat)

    def plate(self, points, z, mat, thick=0.008):
        """Płaski panel o gładkim obrysie w płaszczyźnie xy, na głębokości z, z gumową krawędzią."""
        outline = [(p.x, p.y) for p in spline([(x, y, 0) for x, y in points + points[:1]], 5)][:-1]
        self.slab(outline, z - thick / 2, z + thick / 2, mat)
        self.tube([(x, y, z) for x, y in outline[::2] + outline[:3:2]], 0.0045, 'black', 5)

    def build(self, location, parent=None):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata([blender(v) for v in self.verts], [], self.faces)
        names = list(MATERIALS)
        for name in names:
            mesh.materials.append(bpy.data.materials[name])
        for face, mat in zip(mesh.polygons, self.mats):
            face.material_index = names.index(mat)
            face.use_smooth = True
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        mesh.set_sharp_from_angle(angle=math.radians(38))
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = blender(location)
        obj.parent = parent
        bpy.context.scene.collection.objects.link(obj)
        return obj


def spline(points, per=6):
    """Gładka krzywa (Catmull-Rom) przez punkty."""
    p = [V(q) for q in points]
    p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for k in range(per):
            t = k / per
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t
                              + (3 * b - a - 3 * c + d) * t ** 3))
    out.append(p[-2])
    return out


def wheel(part, c, radius, rim_out, half, rim_half, knobs, knob, spokes):
    """Koło: opona (radius, pół szerokości half), obręcz, piasta i szprychy. knob to (długość, głębokość) kostki."""
    rim_in, height = rim_out - 0.02, radius - rim_out
    long, deep = knob
    crown = radius - deep * 0.6
    part.revolve(c, [(rim_out, -rim_half), (rim_out + height * 0.35, -half), (crown - height * 0.2, -half),
                     (crown, -half * 0.65), (crown, half * 0.65), (crown - height * 0.2, half),
                     (rim_out + height * 0.35, half), (rim_out, rim_half)], 'tyre', 56)
    # kostki bieżnika: rzędy z dwiema na środku na przemian z trzema, skrajne schodzą na bok opony
    for k in range(knobs):
        a = 2 * math.pi * k / knobs
        d, t = V((math.cos(a), math.sin(a), 0)), V((-math.sin(a), math.cos(a), 0))
        for z, wide, drop in (((-0.36, 0.27, 0), (0.36, 0.27, 0)) if k % 2 else ((0, 0.24, 0), (-0.86, 0.2, 0.42), (0.86, 0.2, 0.42))):
            rings = []
            for r, taper in ((crown - 0.006, 1.0), (radius, 0.86)):
                rings.append([c + d * (r - drop * height * 0.2 * (1 + e * (1 if z > 0 else -1))) + t * (s * long / 2 * taper)
                              + Z * ((z + e * wide * taper) * half) for s, e in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            part.loft(rings, 'tyre')
    w = rim_half
    part.revolve(c, [(rim_in, -w), (rim_out + 0.006, -w), (rim_out + 0.006, -w * 0.7), (rim_out - 0.006, -w * 0.5),
                     (rim_out - 0.006, w * 0.5), (rim_out + 0.006, w * 0.7), (rim_out + 0.006, w), (rim_in, w)],
                 'rim', 56)
    part.revolve(c, [(0.012, -0.07), (0.04, -0.066), (0.04, -0.048), (0.022, -0.035), (0.022, 0.035),
                     (0.04, 0.048), (0.04, 0.066), (0.012, 0.07)], 'alloy', 20)
    for k in range(spokes):
        side = 1 if k % 2 else -1
        a = 2 * math.pi * k / spokes
        b = a + (0.75 if k % 4 < 2 else -0.75)  # skrzyżowane szprychy
        hub = c + V((math.cos(b) * 0.038, math.sin(b) * 0.038, 0.055 * side))
        rim = c + V((math.cos(a) * (rim_in + 0.004), math.sin(a) * (rim_in + 0.004), 0.007 * side))
        part.tube([hub, rim], 0.0022, 'chrome', 5)


def sprocket(part, c):
    """Duża zębatka z otworami po lewej stronie tylnego koła."""
    centre = c + V((0, 0, -0.092))
    part.disc(centre, 0.135, 0.006, 'alloy', 48)
    for k in range(6):
        a = 2 * math.pi * k / 6
        d = V((math.cos(a), math.sin(a), 0))
        part.disc(centre + d * 0.085 + V((0, 0, -0.004)), 0.026, 0.004, 'black', 14)
    part.disc(centre + V((0, 0, -0.01)), 0.038, 0.016, 'alloy', 16)


def build_body(body):
    both = (1, -1)
    # rama: cienkie rury, główka, kołyska pod silnikiem i sztywny tył
    head_low, head_top = V((0.452, 0.825, 0)), V((0.408, 0.915, 0))
    body.tube([head_low, head_top], 0.03, 'frame', 14)
    body.tube([(0.415, 0.89, 0), (0.17, 0.80, 0), (-0.06, 0.70, 0), (-0.24, 0.62, 0)], 0.018, 'frame')
    for s in both:
        z = 0.072 * s
        body.tube(spline([(0.45, 0.835, 0.012 * s), (0.35, 0.60, z * 0.8), (0.28, 0.32, z),
                          (0.18, 0.20, z), (-0.05, 0.19, z), (-0.20, 0.24, z), (-0.235, 0.40, z * 0.7),
                          (-0.245, 0.62, 0.025 * s)]), 0.015, 'frame')
        axle = V((REAR.x, REAR.y, 0.09 * s))
        body.tube(spline([(-0.235, 0.62, 0.035 * s), (-0.36, 0.55, 0.075 * s), (-0.50, 0.40, 0.09 * s), axle]),
                  0.012, 'frame')
        body.tube([(-0.20, 0.24, z), (-0.42, 0.28, 0.088 * s), axle], 0.012, 'frame')
        # wysoki chromowany pałąk za tylnym błotnikiem
        body.tube(spline([axle, (-0.80, 0.54, 0.095 * s), (-0.905, 0.72, 0.085 * s), (-0.915, 0.82, 0.07 * s),
                          (-0.85, 0.845, 0.065 * s), (-0.74, 0.775, 0.05 * s)]), 0.009, 'chrome')
        body.tube([(-0.23, 0.63, 0.03 * s), (-0.45, 0.70, 0.055 * s), (-0.56, 0.735, 0.04 * s)], 0.009, 'frame', 6)
        body.disc(axle, 0.02, 0.022, 'chrome', 12)
    body.tube([(-0.915, 0.82, -0.07), (-0.915, 0.82, 0.07)], 0.009, 'chrome', 8)
    body.tube([(REAR.x, REAR.y, -0.11), (REAR.x, REAR.y, 0.11)], 0.01, 'chrome')

    # silnik
    crank = V((0.075, 0.32, 0))
    body.disc(crank, 0.11, 0.13, 'alloy', 28)
    body.disc(crank + V((0, 0, 0.072)), 0.078, 0.028, 'engine', 28)
    body.disc(crank + V((0, 0, -0.072)), 0.09, 0.028, 'alloy', 28)
    body.slab([(-0.09, 0.215), (0.14, 0.215), (0.175, 0.29), (-0.11, 0.30)], -0.055, 0.055, 'engine')
    for k in range(6):
        a = 2 * math.pi * k / 6
        body.disc(crank + V((math.cos(a) * 0.062, math.sin(a) * 0.062, 0.088)), 0.008, 0.012, 'chrome', 8)
    axis = V((0.16, 1, 0)).normalized()
    side = V((axis.y, -axis.x, 0))

    def block(h0, h1, half, depth, mat, power=5):
        rings = []
        for h in (h0, h1):
            c = crank + axis * h
            rings.append([c + side * math.copysign(abs(math.cos(a)) ** (2 / power), math.cos(a)) * half
                          + Z * math.copysign(abs(math.sin(a)) ** (2 / power), math.sin(a)) * depth
                          for a in (2 * math.pi * k / 24 for k in range(24))])
        body.loft(rings, mat)

    block(0.07, 0.22, 0.058, 0.058, 'engine', 2)
    for k in range(7):
        h = 0.095 + 0.018 * k
        block(h, h + 0.006, 0.092, 0.088, 'alloy', 3.5)
    block(0.22, 0.29, 0.078, 0.072, 'alloy')
    block(0.29, 0.335, 0.066, 0.06, 'chrome', 4)
    top = crank + axis * 0.255
    for x in (-0.035, 0.035):
        body.disc(top + side * x + Z * 0.075, 0.016, 0.014, 'chrome', 10)

    # gaźnik i przewody paliwowe
    intake = top + V((-0.075, -0.005, -0.01))
    body.tube([intake + V((0.02, 0, 0)), intake + V((-0.05, 0.004, -0.03))], 0.03, 'alloy', 14)
    body.tube([intake + V((-0.05, 0.004, -0.03)), intake + V((-0.11, 0.008, -0.055))], [0.026, 0.04], 'black', 16)
    body.disc(intake + V((-0.02, -0.042, -0.02)), 0.022, 0.032, 'alloy', 12, (0, 1, 0))
    body.tube(spline([(0.20, 0.74, -0.03), (0.05, 0.66, -0.09), (-0.05, 0.54, -0.09), (intake.x, 0.50, -0.05)], 6),
              0.006, 'black', 6)

    # wydech po prawej: pętla przed silnikiem i tłumik obok tylnego koła
    pipe = spline([top + V((0.06, 0, 0.035)), (0.25, 0.54, 0.09), (0.27, 0.38, 0.12), (0.20, 0.23, 0.14),
                   (0.02, 0.19, 0.15), (-0.22, 0.22, 0.155)], 8)
    body.tube(pipe, 0.025, 'exhaust', 14)
    body.tube([(-0.21, 0.219, 0.155), (-0.30, 0.235, 0.16), (-0.62, 0.285, 0.165), (-0.66, 0.29, 0.165)],
              [0.027, 0.055, 0.055, 0.044], 'exhaust', 22)
    body.tube([(-0.65, 0.289, 0.165), (-0.73, 0.301, 0.165)], 0.022, 'black', 14)
    body.tube([(-0.42, 0.25, 0.13), (-0.42, 0.29, 0.085)], 0.008, 'frame', 6)

    # napęd po lewej: barwna obudowa, sprzęgło i łańcuch
    clutch = V((-0.14, 0.33, -0.105))
    body.plate([(0.11, 0.335), (0.06, 0.40), (-0.14, 0.435), (-0.20, 0.37), (-0.19, 0.26), (-0.12, 0.235),
                (0.07, 0.255)], -0.084, 'tank', 0.022)
    body.disc(clutch, 0.082, 0.028, 'alloy', 32)
    for k in range(8):
        a = 2 * math.pi * k / 8
        body.disc(clutch + V((math.cos(a) * 0.052, math.sin(a) * 0.052, -0.018)), 0.012, 0.01, 'black', 10)
    for y0, y1 in ((0.374, 0.482), (0.286, 0.216)):
        body.tube([(clutch.x, y0, -0.092), (REAR.x, y1, -0.092)], 0.008, 'engine', 6)

    # łukowata osłona przed tylnym kołem, po lewej
    def arc(r, deg):
        return (REAR.x + r * math.cos(math.radians(deg)), REAR.y + r * math.sin(math.radians(deg)))

    body.plate([arc(0.385, d) for d in (62, 40, 18, -4, -26, -46)]
               + [arc(r, d) for r, d in ((0.345, -54), (0.31, -30), (0.30, 0), (0.315, 30), (0.355, 58))],
               -0.108, 'tank')

    # panele: pod siodłem, przy główce ramy i na przedniej rurze
    for s in both:
        body.plate([(-0.53, 0.705), (-0.32, 0.708), (-0.10, 0.69), (-0.125, 0.585), (-0.20, 0.475), (-0.36, 0.435),
                    (-0.52, 0.47), (-0.555, 0.59)], 0.104 * s, 'tank')
        body.plate([(0.405, 0.875), (0.395, 0.775), (0.30, 0.725), (0.17, 0.755), (0.05, 0.752), (0.22, 0.822)],
                   0.052 * s, 'tank')
        body.plate([(0.355, 0.60), (0.345, 0.42), (0.285, 0.25), (0.20, 0.17), (0.215, 0.27), (0.265, 0.45),
                    (0.305, 0.585)], 0.09 * s, 'tank')
    body.disc((0.33, 0.885, 0), 0.02, 0.024, 'chrome', 14, (-0.4, 1, 0))

    # czarne siodło z poprzecznymi żebrami
    seat = [(-0.42, 0.742, 0.012, 0.050), (-0.37, 0.728, 0.028, 0.078), (-0.27, 0.710, 0.030, 0.072),
            (-0.17, 0.705, 0.022, 0.048), (-0.09, 0.708, 0.012, 0.028)]
    body.pill(seat, 'black', 20)

    def seat_top(x):
        for (x0, y0, h0, w0), (x1, y1, h1, w1) in zip(seat, seat[1:]):
            if x <= x1:
                t = max(0, (x - x0) / (x1 - x0))
                return y0 + h0 + (y1 + h1 - y0 - h0) * t, w0 + (w1 - w0) * t
        return seat[-1][1] + seat[-1][2], seat[-1][3]

    for i in range(8):
        x = -0.40 + 0.036 * i
        y, w = seat_top(x)
        body.tube([(x, y - 0.016, -w * 0.96), (x, y - 0.002, -w * 0.72), (x, y + 0.001, 0), (x, y - 0.002, w * 0.72),
                   (x, y - 0.016, w * 0.96)], 0.005, 'black', 5)

    # smukły tylny błotnik
    radius, width, drop = 0.410, 0.150, 0.036
    body.fender(REAR, radius, 42, 138, width, drop, 'tank', 24)
    # przewód świecy i olej: drobiazgi, które łapią oko przy silniku
    body.tube(spline([(0.17, 0.62, 0.02), (0.13, 0.665, 0.05), (0.02, 0.66, 0.06), (-0.06, 0.60, 0.04)], 5), 0.006, 'black', 6)
    body.tube(spline([(0.155, 0.40, -0.09), (0.21, 0.46, -0.10), (0.19, 0.57, -0.085), (0.10, 0.64, -0.06)], 5), 0.007, 'black', 6)

    for s in both:
        body.tube([(-0.045, 0.375, 0.07 * s), (-0.04, 0.38, 0.17 * s)], 0.012, 'engine', 8)
        body.tube([(-0.04, 0.38, 0.17 * s), (-0.04, 0.38, 0.265 * s)], 0.018, 'black', 10)


def build_front(front):
    top = V((0.392, 0.948, 0))
    axis = (top - FRONT).normalized()
    front.tube([PIVOT - axis * 0.075, PIVOT + axis * 0.095], 0.016, 'chrome')
    for s in (1, -1):
        z = 0.072 * s
        low = V((FRONT.x, FRONT.y, z))
        up = V((0.412, 0.91, z))
        # cienkie golenie z kolorową osłoną u góry i harmonijką na dole
        front.tube([up, low.lerp(up, 0.42)], 0.017, 'chrome', 12)
        front.tube([low.lerp(up, 0.44), low + V((-0.012, 0.055, 0))], 0.021, 'alloy', 12)
        front.tube([low.lerp(up, 0.60), low.lerp(up, 0.86)], 0.024, 'tank', 14)
        d = up - low
        for k in range(9):
            front.disc(low + d * (0.17 + 0.024 * k), 0.033 if k % 2 else 0.027, 0.014, 'tank', 14, d)
        # krótki wahacz przy osi
        link = low + V((-0.05, 0.075, 0))
        front.tube([link, low], 0.012, 'alloy', 8)
        front.tube([low + V((0.02, 0.02, 0)), low.lerp(up, 0.18) + V((0.035, 0, 0))], 0.007, 'chrome', 8)
        front.disc(low + V((0, 0, 0.018 * s)), 0.019, 0.018, 'chrome', 12)
        # wysoka kierownica z czarnymi manetkami i dźwigniami
        bar = spline([(0.385, 0.955, 0.035 * s), (0.372, 1.03, 0.075 * s), (0.35, 1.058, 0.15 * s),
                      (0.337, 1.062, 0.29 * s), (0.325, 1.062, 0.42 * s)], 5)
        front.tube(bar, 0.011, 'chrome', 10)
        front.tube([(0.3355, 1.0622, 0.305 * s), (0.325, 1.062, 0.42 * s)], 0.018, 'black', 12)
        front.tube([(0.352, 1.064, 0.285 * s), (0.405, 1.066, 0.31 * s), (0.392, 1.064, 0.40 * s)], 0.005, 'black', 6)
        # linki w luźnych pętlach
        front.tube(spline([(0.355, 1.064, 0.28 * s), (0.47, 1.09, 0.17 * s), (0.485, 1.0, 0.05 * s),
                           (0.43, 0.93, 0.02 * s), (0.40, 0.85, 0.035 * s)], 7), 0.0045, 'black', 5)
    front.tube([(0.385, 0.955, -0.045), (0.385, 0.955, 0.045)], 0.011, 'chrome')
    front.tube([(0.352, 1.052, -0.13), (0.352, 1.052, 0.13)], 0.008, 'chrome', 8)  # poprzeczka kierownicy
    # półki widelca i oś przedniego koła
    for y, x in ((0.915, 0.409), (0.80, 0.466)):
        front.slab([(x - 0.028, y - 0.01), (x + 0.024, y - 0.01), (x + 0.018, y + 0.012), (x - 0.034, y + 0.012)],
                   -0.092, 0.092, 'alloy')
    front.tube([(FRONT.x, FRONT.y, -0.095), (FRONT.x, FRONT.y, 0.095)], 0.009, 'chrome')
    front.fender(FRONT, 0.412, 52, 140, 0.085, 0.016, 'tank', 22)
    for s in (1, -1):
        front.tube([(0.55, 0.66, 0.072 * s), (0.62, 0.72, 0.035 * s)], 0.005, 'alloy', 6)
    front.tube([(0.47, 0.885, 0), (0.515, 0.90, 0)], 0.012, 'engine', 6)  # uchwyt tablicy


def preview(folder):
    """Podgląd z boku i z ukosa, do oglądania modelu bez gry."""
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'MATERIAL'
    scene.display.shading.show_cavity = True
    scene.render.resolution_x, scene.render.resolution_y = 1400, 900
    scene.world = bpy.data.worlds.new('w')
    scene.world.color = (0.25, 0.3, 0.36)
    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.lens = 85
    for name, at in (('bok', (0, 0.6, 5)), ('lewy', (-1.6, 1.2, -4.4)), ('prawy', (3.4, 1.7, 3.4))):
        camera.location = blender(at)
        camera.rotation_euler = (blender((0, 0.55, 0)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(folder, f'motocykl-{name}.png')
        bpy.ops.render.render(write_still=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for name, (color, metal, rough) in MATERIALS.items():
        material = bpy.data.materials.new(name)
        material.diffuse_color = (*color, 1)
        material.use_nodes = True
        bsdf = material.node_tree.nodes['Principled BSDF']
        bsdf.inputs['Base Color'].default_value = (*color, 1)
        bsdf.inputs['Metallic'].default_value = metal
        bsdf.inputs['Roughness'].default_value = rough

    body = Part('body')
    build_body(body)
    front = Part('front', PIVOT)
    build_front(front)
    rear_wheel = Part('rearWheel', REAR)
    wheel(rear_wheel, REAR, REAR_R, 0.250, 0.062, 0.036, 42, (0.026, 0.02), 36)
    sprocket(rear_wheel, REAR)
    front_wheel = Part('frontWheel', FRONT)
    wheel(front_wheel, FRONT, FRONT_R, 0.305, 0.026, 0.017, 60, (0.019, 0.011), 36)

    body.build((0, 0, 0))
    rear_wheel.build(REAR)
    head = front.build(PIVOT)
    front_wheel.build(FRONT - PIVOT, head)

    out = os.path.join(ROOT, 'public', 'models', 'bike.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_texcoords=False)
    triangles = sum(len(f) - 2 for p in (body, front, rear_wheel, front_wheel) for f in p.faces)
    print('trójkąty:', triangles, 'bajty:', os.path.getsize(out))

    if '--preview' in sys.argv:
        preview(sys.argv[sys.argv.index('--preview') + 1])


main()
