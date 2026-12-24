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
from mathutils.bvhtree import BVHTree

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
    'tyre': ((0.016, 0.0155, 0.015), 0.0, 0.92),
    'rim': ((0.035, 0.035, 0.037), 0.6, 0.42),
    'spoke': ((0.30, 0.30, 0.31), 0.9, 0.4),
    'chrome': ((0.60, 0.60, 0.62), 1.0, 0.22),
    'alloy': ((0.26, 0.26, 0.27), 0.9, 0.42),
    'engine': ((0.030, 0.030, 0.032), 0.55, 0.48),
    'black': ((0.010, 0.010, 0.0105), 0.0, 0.62),
    'exhaust': ((0.46, 0.45, 0.43), 1.0, 0.3),
    'frame': ((0.014, 0.014, 0.0155), 0.25, 0.34),
    'red': ((0.50, 0.016, 0.012), 0.1, 0.36),
    # na te gra nakłada malowanie zawodnika: osłony, błotniki, tarcze tylnego koła i tłumik
    'tank': ((0.01, 0.06, 0.55), 0.0, 0.44),
    'fender': ((0.01, 0.06, 0.55), 0.0, 0.3),
    'disc': ((0.01, 0.06, 0.55), 0.0, 0.34),
    'silencer': ((0.62, 0.62, 0.62), 1.0, 0.3),
}


class Part:
    """Siatka jednej części gry, składana z zamkniętych brył."""

    def __init__(self, name, origin=(0, 0, 0)):
        self.name, self.origin = name, V(origin)
        self.verts, self.faces, self.mats, self.crisp = [], [], [], set()

    def add(self, verts, faces, mat, crisp=False):
        base = len(self.verts)
        if crisp:  # załamania blachy zostają ostre nawet przy małym kącie
            self.crisp.update(range(len(self.faces), len(self.faces) + len(faces)))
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

    def pill(self, sections, mat, sides=16, power=2.6, halves=False):
        """Obła bryła wzdłuż x; sections to (x, środek y, połowa wysokości, połowa szerokości).
        halves: oba boki mają osobne miejsce w malowaniu, więc na środku stoją dwa punkty obok siebie."""
        e = 2 / power
        rings = []
        for x, y, hy, hz in sections:
            ring = []
            for k in range(sides):
                c, s = math.cos(2 * math.pi * k / sides), math.sin(2 * math.pi * k / sides)
                at = V((x, y + math.copysign(abs(c) ** e, c) * hy, math.copysign(abs(s) ** e, s) * hz))
                if halves and abs(s) < 1e-9:
                    ring += [at - Z * math.copysign(0.0004, c), at + Z * math.copysign(0.0004, c)]
                else:
                    ring.append(at)
            rings.append(ring)
        self.loft(rings, mat)
        if halves:
            self.mats[-2:] = ['black'] * 2  # czoła łączą oba boki, więc zostają bez malowania

    def fender(self, centre, radius, start, end, wide, mat, steps=16, thick=0.006, crisp=True):
        """Błotnik z płaskim grzbietem i zagiętymi bokami; wide(t) to szerokość wzdłuż łuku, kąty od osi +x."""
        rings = []
        for i in range(steps + 1):
            t = i / steps
            a = math.radians(start + (end - start) * t)
            d, w = V((math.cos(a), math.sin(a), 0)), wide(t) / 2
            section = [(-1, 0.034), (-0.94, 0.016), (-0.6, 0.0), (0, -0.003), (0.6, 0.0), (0.94, 0.016), (1, 0.034)]
            outer = [V(centre) + d * (radius - drop) + Z * (s * w) for s, drop in section]
            rings.append(outer + [p - d * thick for p in outer][::-1])
        n = len(rings[0])
        verts = [p for ring in rings for p in ring]
        faces = [[i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j]
                 for i in range(steps) for j in range(n)]
        faces += [list(range(n))[::-1], list(range(steps * n, (steps + 1) * n))]
        self.add(verts, faces, mat, crisp)

    def cover(self, outline, depth, cuts, side, mat, radius=0.02, thick=0.005):
        """Łamana osłona: obrys (x, y), głębokość z = depth(x, y), cuts to linie załamań (punkt, punkt). Od środka jest czarna."""
        bm = bmesh.new()
        bm.faces.new([bm.verts.new((x, y, 0)) for x, y in rounded(outline, radius)])
        for a, b in cuts:
            along = V((b[0] - a[0], b[1] - a[1], 0))
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-4,
                                   plane_co=(a[0], a[1], 0), plane_no=(-along.y, along.x, 0))
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        for v in bm.verts:
            v.co.z = depth(v.co.x, v.co.y)
        bm.normal_update()
        bm.verts.index_update()
        n = len(bm.verts)
        up = 1 if sum(f.normal.z for f in bm.faces) > 0 else -1
        front = [v.co.copy() for v in bm.verts]
        verts = front + [p - v.normal * up * thick for p, v in zip(front, bm.verts)]
        faces = []
        for f in bm.faces:
            ids = [v.index for v in f.verts]
            faces += [ids, [i + n for i in ids[::-1]]]
        for e in bm.edges:
            if len(e.link_faces) == 1:
                i, j = (v.index for v in e.verts)
                faces.append([i, j, j + n, i + n])
        first = len(self.mats)
        self.add([V((p.x, p.y, p.z * side)) for p in verts], faces, mat, True)
        for k, face in enumerate(faces):
            if min(face) >= n:
                self.mats[first + k] = 'black'
        bm.free()

    def plate(self, points, z, mat, thick=0.008):
        """Płaski panel o gładkim obrysie w płaszczyźnie xy, na głębokości z."""
        outline = [(p.x, p.y) for p in spline([(x, y, 0) for x, y in points + points[:1]], 5)][:-1]
        self.slab(outline, z - thick / 2, z + thick / 2, mat)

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
        owners = {}
        for face in mesh.polygons:
            for key in face.edge_keys:
                owners.setdefault(key, []).append(face)
        for edge in mesh.edges:
            faces = owners[edge.key]
            if len(faces) == 2 and all(f.index in self.crisp for f in faces) and faces[0].normal.angle(faces[1].normal, 0) > math.radians(7):
                edge.use_edge_sharp = True
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = blender(location)
        obj.parent = parent
        bpy.context.scene.collection.objects.link(obj)
        return obj


def rounded(outline, radius, steps=3):
    """Obrys z zaokrąglonymi narożami; punkt (x, y, r) ma własny promień."""
    out = []
    for i, (x, y, *own) in enumerate(outline):
        p, before, after = V((x, y)), V(outline[i - 1][:2]), V(outline[(i + 1) % len(outline)][:2])
        r = min(own[0] if own else radius, (before - p).length * 0.45, (after - p).length * 0.45)
        a, b = p + (before - p).normalized() * r, p + (after - p).normalized() * r
        out += [a * (1 - t) ** 2 + p * 2 * t * (1 - t) + b * t * t for t in (k / steps for k in range(steps + 1))]
    return [(q.x, q.y) for q in out]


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


# rzędy kostek bieżnika na przemian: (miejsce w poprzek, pół szerokości, zejście na bok), ułamki szerokości opony
REAR_ROWS = (((-0.56, 0.17, 0.1), (0, 0.17, 0), (0.56, 0.17, 0.1)),
             ((-0.28, 0.17, 0), (0.28, 0.17, 0), (-0.9, 0.13, 0.45), (0.9, 0.13, 0.45)))
FRONT_ROWS = (((-0.32, 0.22, 0), (0.32, 0.22, 0)), ((0, 0.2, 0), (-0.86, 0.18, 0.42), (0.86, 0.18, 0.42)))


def wheel(part, c, radius, rim_out, half, rim_half, knobs, knob, rows, spokes):
    """Koło: opona (radius, pół szerokości half), obręcz, piasta i szprychy. knob to (długość, głębokość) kostki."""
    rim_in, height = rim_out - 0.02, radius - rim_out
    long, deep = knob
    crown = radius - deep * 0.7
    part.revolve(c, [(rim_out, -rim_half), (rim_out + height * 0.16, -half * 0.84), (rim_out + height * 0.42, -half),
                     (crown - height * 0.2, -half * 0.97), (crown, -half * 0.62), (crown, half * 0.62),
                     (crown - height * 0.2, half * 0.97), (rim_out + height * 0.42, half),
                     (rim_out + height * 0.16, half * 0.84), (rim_out, rim_half)], 'tyre', 56)
    for k in range(knobs):
        a = 2 * math.pi * k / knobs
        d, t = V((math.cos(a), math.sin(a), 0)), V((-math.sin(a), math.cos(a), 0))
        for z, wide, drop in rows[k % 2]:
            verts = []
            for r, taper in ((crown - 0.006, 1.0), (radius, 0.84)):
                verts += [c + d * (r - drop * height * 0.2 * (1 + e * (1 if z > 0 else -1))) + t * (s * long / 2 * taper)
                          + Z * ((z + e * wide * taper) * half) for s, e in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            part.add(verts, [[4, 5, 6, 7]] + [[i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4] for i in range(4)], 'tyre')
    w = rim_half
    part.revolve(c, [(rim_in, -w), (rim_out + 0.006, -w), (rim_out + 0.006, -w * 0.7), (rim_out - 0.006, -w * 0.5),
                     (rim_out - 0.006, w * 0.5), (rim_out + 0.006, w * 0.7), (rim_out + 0.006, w), (rim_in, w)],
                 'rim', 56)
    part.revolve(c, [(0.012, -0.07), (0.034, -0.066), (0.034, -0.05), (0.02, -0.036), (0.02, 0.036),
                     (0.034, 0.05), (0.034, 0.066), (0.012, 0.07)], 'alloy', 18)
    for k in range(spokes):
        side = 1 if k % 2 else -1
        a = 2 * math.pi * k / spokes
        b = a + (0.75 if k % 4 < 2 else -0.75)  # skrzyżowane szprychy
        hub = c + V((math.cos(b) * 0.032, math.sin(b) * 0.032, 0.056 * side))
        rim = c + V((math.cos(a) * (rim_in + 0.004), math.sin(a) * (rim_in + 0.004), 0.007 * side))
        part.tube([hub, rim], 0.0019, 'spoke', 4)


def rear_hub(part, c):
    """Pełna tarcza po prawej stronie tylnego koła, a po lewej zębatka przed szprychami."""
    part.revolve(c, [(0.036, 0.064), (0.12, 0.060), (0.238, 0.040), (0.238, 0.037), (0.036, 0.061)], 'disc', 40)
    part.revolve(c, [(0.036, 0.0605), (0.237, 0.0365), (0.237, 0.034), (0.036, 0.058)], 'black', 32)
    for k in range(6):
        a = 2 * math.pi * (k + 0.5) / 6
        part.disc(c + V((math.cos(a) * 0.222, math.sin(a) * 0.222, 0.044)), 0.006, 0.006, 'alloy', 6)
    centre = c + V((0, 0, -0.092))
    part.revolve(centre, [(0.082, -0.003), (0.122, -0.003), (0.122, 0.003), (0.082, 0.003)], 'alloy', 48)
    for k in range(5):
        a = 2 * math.pi * k / 5
        d = V((math.cos(a), math.sin(a), 0))
        part.tube([centre + d * 0.03, centre + d * 0.09], 0.011, 'alloy', 4)
    part.disc(centre, 0.036, 0.02, 'alloy', 16)


# Osłony z boku; te same obrysy maluje src/render/livery.ts. Prawy bok ogląda trybuna, więc zakrywa go jedna
# wielka plansza od główki ramy aż do tłumika. Po lewej są napęd i noga zawodnika, więc tylko dwa małe panele.
BOARD = [(0.425, 0.905), (0.432, 0.80, 0.03), (0.36, 0.62, 0.04), (0.30, 0.525, 0.03), (0.06, 0.55, 0.05),
         (-0.10, 0.475, 0.04), (-0.165, 0.362), (-0.585, 0.372), (-0.715, 0.70), (-0.70, 0.752), (-0.46, 0.735, 0.08),
         (-0.25, 0.70, 0.08), (-0.06, 0.725, 0.08), (0.16, 0.815, 0.1)]
PANEL = [(-0.70, 0.745), (-0.64, 0.665), (-0.42, 0.60, 0.06), (-0.17, 0.585), (-0.075, 0.655), (-0.25, 0.70, 0.08),
         (-0.46, 0.735, 0.08)]
TANK = [(0.425, 0.905), (0.432, 0.80, 0.03), (0.36, 0.655, 0.04), (0.27, 0.60, 0.04), (0.08, 0.615, 0.05), (-0.045, 0.655),
        (-0.055, 0.735), (0.16, 0.815, 0.1)]
BOARD_FOLD = [(-0.72, 0.690), (-0.10, 0.610), (0.10, 0.700), (0.44, 0.818)]
PANEL_FOLD = [(-0.72, 0.700), (-0.05, 0.625)]
TANK_FOLD = [(-0.06, 0.690), (0.44, 0.818)]


def folded(line, widest, above, below, bulge=0):
    """Głębokość osłony złamanej wzdłuż łamanej `line`, pod nią wypukłej; przy główce ramy osłony się schodzą."""
    def depth(x, y):
        k = max(0, min(len(line) - 2, sum(x > q[0] for q in line) - 1))
        (x0, y0), (x1, y1) = line[k], line[k + 1]
        d = y - (y0 + (y1 - y0) * (x - x0) / (x1 - x0))
        taper = 1 - 0.58 * max(0, min(1, (x + 0.10) / 0.53))
        return (widest - (above * d if d > 0 else bulge * d * d - below * d)) * taper
    return depth


def cuts(line, xs):
    return list(zip(line, line[1:])) + [((x, 0), (x, 1)) for x in xs]


def build_body(body):
    both = (1, -1)
    # rama: czarne rury, główka, dwie rury przed silnikiem, kołyska i sztywny tył
    body.tube([(0.452, 0.825, 0), (0.408, 0.915, 0)], 0.029, 'frame', 14)
    body.tube([(0.415, 0.87, 0), (0.17, 0.745, 0), (-0.06, 0.66, 0), (-0.25, 0.62, 0)], 0.019, 'frame')
    for s in both:
        body.tube(spline([(0.445, 0.835, 0.012 * s), (0.378, 0.66, 0.05 * s), (0.322, 0.50, 0.108 * s),
                          (0.288, 0.34, 0.110 * s), (0.215, 0.212, 0.095 * s), (0.08, 0.172, 0.085 * s),
                          (-0.12, 0.178, 0.08 * s), (-0.225, 0.25, 0.075 * s), (-0.243, 0.42, 0.05 * s),
                          (-0.25, 0.62, 0.025 * s)], 5), 0.0145, 'frame')
        axle = V((REAR.x, REAR.y, 0.092 * s))
        body.tube(spline([(-0.24, 0.62, 0.035 * s), (-0.36, 0.55, 0.066 * s), (-0.50, 0.43, 0.077 * s), axle], 4),
                  0.011, 'frame', 8)
        body.tube([(-0.21, 0.235, 0.075 * s), (-0.42, 0.28, 0.088 * s), axle], 0.012, 'frame', 8)
        body.tube([axle, (-0.80, 0.56, 0.082 * s), (-0.875, 0.665, 0.052 * s)], 0.006, 'frame', 6)  # wspornik błotnika
        body.disc(axle + Z * (0.012 * s), 0.02, 0.022, 'chrome', 12)
    body.tube([(REAR.x, REAR.y, -0.115), (REAR.x, REAR.y, 0.115)], 0.009, 'chrome', 8)

    # silnik leży: cylinder pochylony mocno do przodu, pod zbiornikiem gaźnik
    crank = V((-0.02, 0.305, 0))
    tilt = math.radians(33)
    axis = V((math.cos(tilt), math.sin(tilt), 0))
    side = V((axis.y, -axis.x, 0))  # w dół i do przodu, tam jest wydech
    body.disc(crank, 0.108, 0.125, 'engine', 28)
    body.disc(crank + Z * 0.068, 0.082, 0.03, 'alloy', 28)
    body.disc(crank + Z * 0.088, 0.050, 0.016, 'engine', 20)
    for k in range(8):
        a = 2 * math.pi * k / 8
        body.disc(crank + V((math.cos(a) * 0.068, math.sin(a) * 0.068, 0.086)), 0.0065, 0.008, 'chrome', 6)
    for s in both:  # blachy, w których silnik wisi w ramie
        body.slab([(-0.21, 0.24), (-0.10, 0.185), (0.12, 0.19), (0.17, 0.25), (0.10, 0.36), (-0.02, 0.43), (-0.20, 0.42)],
                  0.063 * s, 0.067 * s, 'alloy' if s < 0 else 'engine')
        for x, y in ((-0.175, 0.27), (-0.165, 0.395), (-0.09, 0.205), (0.105, 0.208), (0.148, 0.252), (0.0, 0.415)):
            body.disc((x, y, 0.069 * s), 0.0085, 0.008, 'chrome', 6)

    def block(h0, h1, half, depth, mat, power=5.0):
        rings = []
        for h in (h0, h1):
            c = crank + axis * h
            rings.append([c + side * math.copysign(abs(math.cos(a)) ** (2 / power), math.cos(a)) * half
                          + Z * math.copysign(abs(math.sin(a)) ** (2 / power), math.sin(a)) * depth
                          for a in (2 * math.pi * k / 20 for k in range(20))])
        body.loft(rings, mat)

    block(0.08, 0.215, 0.068, 0.066, 'engine', 2)
    for k in range(8):
        block(0.098 + 0.0140 * k, 0.1025 + 0.0140 * k, 0.104, 0.098, 'engine', 4)
    block(0.212, 0.275, 0.080, 0.076, 'engine')
    for k in range(4):
        block(0.216 + 0.0145 * k, 0.2215 + 0.0145 * k, 0.112, 0.102, 'engine', 5)
    block(0.272, 0.312, 0.076, 0.068, 'alloy', 4)
    head = crank + axis * 0.24
    for x in (-0.045, 0.045):
        for z in (-0.04, 0.04):
            body.disc(crank + axis * 0.314 + side * x + Z * z, 0.008, 0.01, 'chrome', 6, axis)
    # czerwona pokrywa na boku głowicy i świeca z przewodem
    c = head + Z * 0.104
    body.loft([[c + axis * x + side * y + Z * z for x, y in ((-0.024, -0.034), (0.024, -0.034), (0.024, 0.034), (-0.024, 0.034))]
               for z in (-0.006, 0.006)], 'red')
    body.tube(spline([head - side * 0.05 - Z * 0.095, head - side * 0.12 - Z * 0.105, (0.08, 0.60, -0.07), (-0.02, 0.60, -0.04)], 4),
              0.0055, 'red', 6)

    intake = head - side * 0.085
    up = -side
    body.tube([intake, intake + up * 0.05 + V((-0.02, 0, 0))], 0.026, 'alloy', 12)
    body.tube([intake + up * 0.045 + V((-0.02, 0, 0)), intake + up * 0.085 + V((-0.055, 0, 0))], 0.034, 'alloy', 14)
    body.tube([intake + up * 0.085 + V((-0.055, 0, 0)), intake + up * 0.105 + V((-0.115, 0, 0))], [0.030, 0.043], 'black', 16)
    body.tube(spline([(0.24, 0.70, -0.03), (0.17, 0.62, -0.075), (0.12, 0.54, -0.07), intake + V((-0.03, 0.03, -0.03))], 4),
              0.005, 'black', 6)
    body.pill([(-0.235, 0.545, 0.05, 0.045), (-0.215, 0.545, 0.075, 0.066), (-0.105, 0.55, 0.07, 0.066), (-0.085, 0.55, 0.05, 0.045)],
              'engine', 14, 4)  # zbiornik oleju
    body.tube(spline([(-0.12, 0.49, 0.05), (-0.10, 0.44, 0.075), (-0.05, 0.40, 0.08)], 4), 0.006, 'black', 6)

    # wydech: spod głowicy, łukiem pod silnikiem na prawo i do wąskiego tłumika
    port = head + side * 0.085
    pipe = spline([port, port + side * 0.035 + Z * 0.012, (0.264, 0.285, 0.055), (0.240, 0.195, 0.122),
                   (0.13, 0.152, 0.142), (-0.06, 0.162, 0.150), (-0.27, 0.215, 0.156)], 6)
    body.tube(pipe, 0.0215, 'exhaust', 12)
    body.disc(port + side * 0.004, 0.032, 0.012, 'engine', 14, side)
    can = [V((-0.255, 0.211, 0.156)), V((-0.315, 0.229, 0.158)), V((-0.745, 0.350, 0.160)), V((-0.785, 0.361, 0.160))]
    body.tube([can[0], can[1]], [0.024, 0.043], 'exhaust', 20)
    body.tube([can[1], can[2]], 0.043, 'silencer', 20)
    body.tube([can[2], can[3]], [0.043, 0.030], 'black', 20)
    body.tube([can[3], can[3] + (can[3] - can[2])], 0.017, 'black', 12)
    body.tube([(-0.47, 0.275, 0.12), (-0.47, 0.30, 0.088)], 0.007, 'frame', 6)

    # napęd po lewej: osłona łańcucha pierwotnego, odkryte sprzęgło i łańcuch do koła
    clutch = V((-0.205, 0.355, -0.105))
    body.plate([(0.06, 0.30), (0.035, 0.375), (-0.17, 0.445), (-0.285, 0.41), (-0.29, 0.31), (-0.20, 0.262), (0.0, 0.225)],
               -0.084, 'black', 0.02)
    body.disc(clutch, 0.074, 0.03, 'alloy', 28)
    body.disc(clutch - Z * 0.018, 0.030, 0.014, 'engine', 16)
    for k in range(6):
        a = 2 * math.pi * k / 6
        body.disc(clutch + V((math.cos(a) * 0.051, math.sin(a) * 0.051, -0.017)), 0.012, 0.01, 'chrome', 8)
    for y0, y1 in ((0.405, 0.458), (0.305, 0.222)):
        body.tube([(clutch.x, y0, -0.092), (REAR.x, y1, -0.092)], 0.0075, 'engine', 4)

    body.cover(BOARD, folded(BOARD_FOLD, 0.116, 0.36, -0.08, 0.5),
               cuts(BOARD_FOLD, (-0.56, -0.40, -0.25, -0.10, 0.10, 0.27)) + [((0, y), (1, y)) for y in (0.42, 0.47, 0.52, 0.57)], 1, 'tank')
    body.cover(PANEL, folded(PANEL_FOLD, 0.104, 0.34, 0.2), cuts(PANEL_FOLD, (-0.55, -0.40, -0.25)), -1, 'tank')
    body.cover(TANK, folded(TANK_FOLD, 0.098, 0.42, 0.24), cuts(TANK_FOLD, (0.06, 0.18, 0.30)), -1, 'tank')
    body.pill([(0.405, 0.888, 0.014, 0.030), (0.30, 0.853, 0.020, 0.040), (0.16, 0.802, 0.022, 0.054), (0.04, 0.757, 0.020, 0.062),
               (-0.05, 0.726, 0.014, 0.066)], 'tank', 14, 3, True)
    body.disc((0.285, 0.872, 0), 0.022, 0.018, 'engine', 16, (-0.36, 1, 0))

    # cienkie czarne siodło z podniesionym tyłem
    body.pill([(-0.488, 0.822, 0.010, 0.040), (-0.470, 0.800, 0.030, 0.066), (-0.430, 0.764, 0.034, 0.078),
               (-0.37, 0.736, 0.026, 0.080), (-0.27, 0.716, 0.026, 0.074), (-0.17, 0.710, 0.022, 0.050), (-0.08, 0.714, 0.012, 0.030)],
              'black', 18, 3)

    body.fender(REAR, 0.408, 74, 147, lambda t: 0.168 - 0.044 * t, 'fender', 14)
    # deflektor za tylnym kołem: ramię z prawej strony, czerwony stożek i okrągła klapa tuż nad torem
    body.tube(spline([(REAR.x, REAR.y, 0.104), (-0.80, 0.345, 0.104), (-0.95, 0.325, 0.085), (-1.015, 0.262, 0.035)], 4), 0.0095, 'red', 8)
    body.tube([(-1.008, 0.275, 0.040), (-1.022, 0.235, 0.024), (-1.052, 0.160, 0.008)], [0.017, 0.022, 0.056], 'red', 18)
    tilt_back = V((-0.5, -0.87, 0)).normalized()
    body.revolve((-1.056, 0.150, 0.007), [(0.004, 0.0), (0.05, 0.002), (0.082, 0.016), (0.084, 0.020), (0.05, 0.007), (0.004, 0.005)],
                 'chrome', 28, tilt_back)

    for s in both:  # podnóżki
        body.tube([(-0.01, 0.375, 0.065 * s), (0.015, 0.382, 0.17 * s)], 0.011, 'engine', 8)
        body.tube([(0.015, 0.382, 0.17 * s), (0.015, 0.382, 0.262 * s)], 0.016, 'black', 8)


def build_front(front):
    top = V((0.392, 0.948, 0))
    axis = (top - V((0.60, 0.45, 0))).normalized()
    front.tube([PIVOT - axis * 0.075, PIVOT + axis * 0.095], 0.015, 'alloy')
    for s in (1, -1):
        z = 0.066 * s
        hub = V((FRONT.x, FRONT.y, z))
        up, low = V((0.404, 0.925, z)), V((0.598, 0.438, z))
        # czarne golenie: grubsze u góry, na dole krótki wahacz z gumowym amortyzatorem
        front.tube([up, up.lerp(low, 0.55), low], [0.021, 0.021, 0.016], 'frame', 12)
        front.tube([up.lerp(low, 0.30), up.lerp(low, 0.36)], 0.0245, 'alloy', 12)
        front.tube([low + V((-0.012, 0.012, 0)), hub + V((0.012, -0.006, 0))], 0.013, 'frame', 8)
        front.tube([up.lerp(low, 0.74) + V((0.022, 0.006, 0.004 * s)), hub + V((-0.018, 0.028, 0.004 * s))], 0.0135, 'black', 8)
        front.disc(low + Z * (0.012 * s), 0.015, 0.012, 'chrome', 10)
        front.disc(hub + Z * (0.016 * s), 0.017, 0.016, 'chrome', 12)
        # wysoka czarna kierownica z manetkami i dźwigniami
        bar = spline([(0.385, 0.955, 0.035 * s), (0.372, 1.03, 0.075 * s), (0.35, 1.058, 0.15 * s),
                      (0.337, 1.062, 0.29 * s), (0.325, 1.062, 0.42 * s)], 5)
        front.tube(bar, 0.0115, 'frame', 10)
        front.tube([(0.3355, 1.0622, 0.305 * s), (0.325, 1.062, 0.42 * s)], 0.0175, 'black', 12)
        front.tube([(0.352, 1.064, 0.285 * s), (0.405, 1.066, 0.31 * s), (0.392, 1.064, 0.40 * s)], 0.005, 'alloy', 6)
        front.tube([(0.339, 1.063, 0.268 * s), (0.337, 1.063, 0.296 * s)], 0.019, 'engine', 10)
        # linki w luźnych pętlach
        front.tube(spline([(0.355, 1.064, 0.28 * s), (0.45, 1.08, 0.17 * s), (0.465, 1.0, 0.05 * s),
                           (0.43, 0.93, 0.02 * s), (0.40, 0.85, 0.035 * s)], 6), 0.0042, 'black', 5)
    front.tube([(0.385, 0.955, -0.045), (0.385, 0.955, 0.045)], 0.012, 'alloy')
    front.tube([(0.352, 1.052, -0.13), (0.352, 1.052, 0.13)], 0.008, 'frame', 8)  # poprzeczka kierownicy
    front.tube([(0.352, 1.052, -0.075), (0.352, 1.052, 0.075)], 0.020, 'black', 12)  # gąbka na poprzeczce
    # półki widelca i oś przedniego koła
    for y, x in ((0.915, 0.408), (0.795, 0.457)):
        front.slab([(x - 0.030, y - 0.011), (x + 0.026, y - 0.011), (x + 0.020, y + 0.013), (x - 0.036, y + 0.013)],
                   -0.088, 0.088, 'alloy')
    front.tube([(FRONT.x, FRONT.y, -0.088), (FRONT.x, FRONT.y, 0.088)], 0.009, 'chrome', 8)
    front.fender(FRONT, 0.408, 60, 156, lambda t: 0.076 + 0.026 * math.sin(math.pi * t), 'fender', 18)
    for s in (1, -1):
        front.tube([(0.522, 0.63, 0.062 * s), (0.56, 0.725, 0.036 * s)], 0.005, 'frame', 6)


def shade(objects, rays=72, reach=0.28):
    """Cieniowanie zakamarków w kolorze wierzchołków: ile nieba zasłaniają sąsiednie części."""
    golden = math.pi * (3 - math.sqrt(5))
    sphere = [V((math.cos(golden * k) * math.sqrt(1 - z * z), math.sin(golden * k) * math.sqrt(1 - z * z), z))
              for k in range(rays * 2) for z in (1 - (2 * k + 1) / (rays * 2),)]

    def tree(parts):
        verts, faces = [], []
        for o in parts:
            base = len(verts)
            verts += [o.matrix_world @ v.co for v in o.data.vertices]
            faces += [[base + i for i in p.vertices] for p in o.data.polygons]
        return BVHTree.FromPolygons(verts, faces)

    whole = tree(objects)
    for o in objects:
        around = tree([o]) if o.name.endswith('Wheel') else whole  # koło się obraca, więc cień innych części by wirował
        colors = o.data.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
        for v in o.data.vertices:
            normal = v.normal
            at = o.matrix_world @ v.co + normal * 0.0015
            hidden = total = 0.0
            for d in sphere:
                cos = d.dot(normal)
                if cos <= 0.05:
                    continue
                total += cos
                hit, facing, _, distance = around.ray_cast(at, d, reach)
                # trafienie od środka znaczy, że punkt siedzi w innej bryle i i tak go nie widać
                if hit and facing.dot(d) < 0:
                    hidden += cos * (1 - distance / reach) ** 0.5
            light = 1 - hidden / total if total else 1
            colors.data[v.index].color = (light, light, light, 1)
        o.data.color_attributes.active_color = colors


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
    wheel(rear_wheel, REAR, REAR_R, 0.250, 0.062, 0.036, 70, (0.0175, 0.012), REAR_ROWS, 36)
    rear_hub(rear_wheel, REAR)
    front_wheel = Part('frontWheel', FRONT)
    wheel(front_wheel, FRONT, FRONT_R, 0.305, 0.026, 0.017, 76, (0.015, 0.0075), FRONT_ROWS, 36)

    made = [body.build((0, 0, 0)), rear_wheel.build(REAR), front.build(PIVOT)]
    made.append(front_wheel.build(FRONT - PIVOT, made[2]))
    bpy.context.view_layer.update()
    shade(made)

    out = os.path.join(ROOT, 'public', 'models', 'bike.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_texcoords=False,
                              export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True)
    for p in (body, front, rear_wheel, front_wheel):
        print(p.name, 'trójkąty:', sum(len(f) - 2 for f in p.faces))
    print('razem:', sum(len(f) - 2 for p in (body, front, rear_wheel, front_wheel) for f in p.faces), 'bajty:', os.path.getsize(out))

    if '--preview' in sys.argv:
        preview(sys.argv[sys.argv.index('--preview') + 1])


main()
