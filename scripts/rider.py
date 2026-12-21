# Buduje strój i kask zawodnika na szkielecie z public/models/rider.glb i zapisuje public/models/kit.glb.
# Siatki są w pozie spoczynkowej, z wagami do kości; kolory zawodnika nakłada gra (src/render/rider.ts).
# Kurtka i spodnie mają dwa kształty docelowe (prosto, skret) z symulacji tkaniny w pozach gry
# ze scripts/rider-poses.json (patrz scripts/rider-poses.mjs).
# Uruchomienie: blender -b --python scripts/rider.py
import bpy, bmesh, json, math, os
import numpy as np
from mathutils import Vector as V, Matrix, Quaternion

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=ROOT + '/public/models/rider.glb')
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
body = next(o for o in bpy.data.objects if o.type == 'MESH' and len(o.data.vertices) > 1000)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o is not body:
        bpy.data.objects.remove(o)
J = {b.name: arm.matrix_world @ b.head_local for b in arm.data.bones}
X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))  # z w górę, przód to -y, lewa strona +x

# materiały to tylko nazwy, po których gra dobiera kolor i cieniowanie
MAT = {n: bpy.data.materials.new(n) for n in
       ('kurtka', 'spodnie', 'rekawice', 'czern', 'biel', 'szary', 'metal', 'skorupa', 'front', 'smuga', 'pasek', 'szyba')}
parts = []  # siatki stroju: (obiekt, kość albo None, gdy wagi bierze ze skóry)


def link(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def select(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply(o, kind, **kw):
    select(o)
    m = o.modifiers.new(kind, kind)
    for k, v in kw.items():
        setattr(m, k, v)
    bpy.ops.object.modifier_apply(modifier=m.name)


def finish(o, mat, bone=None, tris=None):
    if tris:
        n = sum(len(p.vertices) - 2 for p in o.data.polygons)
        if n > tris:
            apply(o, 'DECIMATE', ratio=tris / n)
    o.data.materials.clear()
    o.data.materials.append(MAT[mat])
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    parts.append((o, bone))
    return o


def loft(bm, rings, n):
    vs = []
    for c, u, v, ru, rv, e in rings:
        row = []
        for i in range(n):
            a = 2 * math.pi * i / n
            cs, sn = math.cos(a), math.sin(a)
            row.append(bm.verts.new(c + u * (math.copysign(abs(cs) ** e, cs) * ru) + v * (math.copysign(abs(sn) ** e, sn) * rv)))
        vs.append(row)
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(vs[0][::-1])
    bm.faces.new(vs[-1])


def tube(bm, pts, radii, n=32):
    rings = []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        ref = V((0, -1, 0)) if abs(d.y) < 0.8 else V((0, 0, 1))
        u = (ref - d * ref.dot(d)).normalized()
        rings.append((p, u, d.cross(u), radii[i], radii[i], 1.0))
    loft(bm, rings, n)


def torso_ring(z, w, front, back, e=0.8):
    return (V((0, 0.012 + (back - front) / 2, z)), X, Y, w, (front + back) / 2, e)


def fuse(name, bm, voxel, smooth_it):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = link(name, bm)
    apply(o, 'REMESH', mode='VOXEL', voxel_size=voxel)
    apply(o, 'SMOOTH', factor=0.6, iterations=smooth_it)
    return o


# ---------- kurtka ----------
bm = bmesh.new()
loft(bm, [torso_ring(*r) for r in [
    (1.0, 0.118, 0.082, 0.078), (1.045, 0.134, 0.098, 0.098), (1.10, 0.138, 0.098, 0.102),
    (1.20, 0.150, 0.112, 0.108), (1.30, 0.170, 0.128, 0.118), (1.38, 0.190, 0.122, 0.122),
    (1.45, 0.200, 0.098, 0.112), (1.50, 0.150, 0.075, 0.095), (1.535, 0.078, 0.068, 0.078), (1.565, 0.068, 0.062, 0.070)]], 48)
for s, side in ((1, 'l'), (-1, 'r')):
    sh, el, hd = J['upperarm_' + side], J['lowerarm_' + side], J['hand_' + side]
    pts = [V((s * 0.12, sh.y, 1.41)), sh + V((-s * 0.02, 0, -0.008)), sh.lerp(el, 0.45), sh.lerp(el, 0.8), el,
           el.lerp(hd, 0.22), el.lerp(hd, 0.55), el.lerp(hd, 0.93)]
    # łokieć grubszy niż w renderach: gra nie zachowuje objętości przy zgięciu
    tube(bm, pts, [0.075, 0.070, 0.058, 0.063, 0.072, 0.064, 0.048, 0.035])
jacket = fuse('kurtka', bm, 0.009, 6)
apply(jacket, 'REMESH', mode='VOXEL', voxel_size=0.015)
finish(jacket, 'kurtka')

# ---------- spodnie ----------
bm = bmesh.new()
loft(bm, [torso_ring(*r, e=1.0) for r in [(0.865, 0.085, 0.068, 0.062), (0.895, 0.125, 0.090, 0.082), (0.94, 0.148, 0.100, 0.092),
                                          (0.99, 0.142, 0.102, 0.098), (1.035, 0.140, 0.100, 0.102), (1.065, 0.134, 0.094, 0.096)]], 48)
for s in (1, -1):
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0,
                               matrix=Matrix.Translation((s * 0.066, 0.068, 0.925)) @ Matrix.Diagonal((0.078, 0.076, 0.088, 1.0)))
for s, side in ((1, 'l'), (-1, 'r')):
    hip, knee, ankle = J['thigh_' + side], J['calf_' + side], J['foot_' + side]
    pts = [V((s * 0.085, hip.y, 0.985)), hip + V((s * 0.006, 0, -0.06)), hip.lerp(knee, 0.3), hip.lerp(knee, 0.55),
           hip.lerp(knee, 0.82), knee, knee.lerp(ankle, 0.16), knee.lerp(ankle, 0.38), knee.lerp(ankle, 0.62)]
    tube(bm, pts, [0.092, 0.101, 0.089, 0.078, 0.078, 0.086, 0.074, 0.062, 0.052])
trousers = fuse('spodnie', bm, 0.009, 6)
apply(trousers, 'REMESH', mode='VOXEL', voxel_size=0.015)
finish(trousers, 'spodnie')


# ---------- rękawice z mankietem ----------
def hand_weight(v):
    return sum(g.weight for g in v.groups if any(k in body.vertex_groups[g.group].name
                                                  for k in ('hand', 'thumb', 'index', 'middle', 'ring', 'pinky')))


world = body.matrix_world
keep = [hand_weight(v) > 0.5 for v in body.data.vertices]
bm = bmesh.new()
bm.from_mesh(body.data)
bm.transform(world)
bm.normal_update()
for i, v in enumerate(bm.verts):
    if keep[i]:
        v.co += v.normal * 0.0045
bmesh.ops.delete(bm, geom=[v for i, v in enumerate(bm.verts) if not keep[i]], context='VERTS')
# dłoń z modelu jest pocięta na szwach i otwarta w nadgarstku; scalanie wymaga zamkniętej siatki
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0006)
bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
for side in ('l', 'r'):
    el, wr = J['lowerarm_' + side], J['hand_' + side]
    mid = (J['index_01_' + side] + J['pinky_01_' + side]) / 2
    tube(bm, [el.lerp(wr, 0.74), el.lerp(wr, 0.84), el.lerp(wr, 0.94), wr, wr.lerp(mid, 0.35), wr.lerp(mid, 0.6)],
         [0.043, 0.044, 0.040, 0.034, 0.033, 0.028])
finish(fuse('rekawice', bm, 0.0032, 4), 'rekawice', tris=5000)
for side in ('l', 'r'):
    el, wr = J['lowerarm_' + side], J['hand_' + side]
    d, c = (wr - el).normalized(), el.lerp(wr, 0.86)
    bm = bmesh.new()
    tube(bm, [c - d * 0.014, c + d * 0.014], [0.0455, 0.0445], 20)
    finish(link('opaska', bm), 'czern', 'lowerarm_' + side)

# ---------- buty, klamry i stalowa laczka ----------
for s, side in ((1, 'l'), (-1, 'r')):
    knee, ankle, ball = J['calf_' + side], J['foot_' + side], J['ball_' + side]
    d = (ankle - knee).normalized()
    bm = bmesh.new()
    top = knee.lerp(ankle, 0.42)
    tube(bm, [top, top.lerp(ankle, 0.08), top.lerp(ankle, 0.5), ankle - d * 0.03, ankle + d * 0.035], [0.058, 0.064, 0.055, 0.052, 0.05])
    toe = (ball - ankle).normalized()
    tube(bm, [ankle - toe * 0.055 + d * 0.035, ankle + toe * 0.04 + d * 0.02, ball - d * 0.012, ball + toe * 0.05 - d * 0.005, ball + toe * 0.085],
         [0.05, 0.058, 0.05, 0.043, 0.02])
    boot = finish(fuse('but_' + side, bm, 0.006, 3), 'czern', tris=1400)
    for f in (0.2, 0.42, 0.64, 0.86):
        c, r = top.lerp(ankle, f), 0.064 - 0.012 * f
        bm = bmesh.new()
        tube(bm, [c - d * 0.011, c + d * 0.011], [r + 0.0015, r + 0.0015], 16)
        finish(link('klamra', bm), 'szary', 'calf_' + side)
    if side == 'l':
        pts = [v.co.copy() for v in boot.data.vertices]
        zmin = min(p.z for p in pts)
        low = [p for p in pts if p.z < zmin + 0.05]
        y0, y1 = min(p.y for p in low), max(p.y for p in low)  # y0 to czubek
        bm = bmesh.new()
        rows = []
        for i in range(17):
            y = y1 + (y0 - y1) * i / 16
            near = [p.x for p in low if abs(p.y - y) < 0.025]
            mid, half = (min(near) + max(near)) / 2, (max(near) - min(near)) / 2 + 0.003
            rise = max(0.0, (y0 + 0.055 - y) / 0.055) ** 2 * 0.030
            rows.append([bm.verts.new((mid + half * k, y, zmin - 0.001 + rise)) for k in (-1, -0.5, 0, 0.5, 1)])
        for a, b in zip(rows, rows[1:]):
            for k in range(4):
                bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
        plate = link('laczka', bm)
        apply(plate, 'SOLIDIFY', thickness=0.007, offset=0)
        finish(plate, 'metal', 'ball_l')

# ---------- kołnierz i ochraniacz pleców ----------
bm = bmesh.new()
n, m, c = 32, 10, V((0, 0.025, 1.53))
rows = []
for i in range(n):
    a = 2 * math.pi * i / n
    row = []
    for j in range(m):
        b = 2 * math.pi * j / m
        rr = 0.024 * math.cos(b)
        row.append(bm.verts.new(c + V((math.cos(a) * (0.092 + rr), math.sin(a) * (0.098 + rr), 0.0168 * math.sin(b) + 0.022 * math.sin(a)))))
    rows.append(row)
for i in range(n):
    for j in range(m):
        bm.faces.new((rows[i][j], rows[(i + 1) % n][j], rows[(i + 1) % n][(j + 1) % m], rows[i][(j + 1) % m]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
finish(link('kolnierz', bm), 'biel', 'spine_03')
bm = bmesh.new()
bmesh.ops.create_cube(bm, size=1)
bmesh.ops.scale(bm, vec=(0.17, 0.022, 0.13), verts=bm.verts)
bmesh.ops.translate(bm, vec=(0, 0.118, 1.445), verts=bm.verts)
prot = link('ochraniacz', bm)
apply(prot, 'SUBSURF', levels=2)
finish(prot, 'czern', 'spine_03')

# ---------- wagi i jedna siatka ze szkieletem ----------
for o, bone in parts:
    if bone:
        o.vertex_groups.new(name=bone).add(range(len(o.data.vertices)), 1.0, 'REPLACE')
    else:
        for vg in body.vertex_groups:
            o.vertex_groups.new(name=vg.name)
        apply(o, 'DATA_TRANSFER', object=body, use_vert_data=True, data_types_verts={'VGROUP_WEIGHTS'},
              vert_mapping='POLYINTERP_NEAREST')

# ---------- kształty z symulacji w pozach gry ----------
for o, _ in parts:
    select(o)
    bpy.ops.object.vertex_group_limit_total(limit=4)  # gra liczy cztery kości na wierzchołek
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)

POSES = json.load(open(ROOT + '/scripts/rider-poses.json'))
C = Matrix.Rotation(math.pi / 2, 4, 'X')  # z układu glTF (y w górę) do Blendera (z w górę)
BONES = [b.name for b in arm.data.bones]  # rodzice przed dziećmi
PARENT = {b.name: b.parent.name if b.parent else None for b in arm.data.bones}
FRAMES = 30


def skin_matrices(pose):
    out = {}
    for n in BONES:
        e = pose['bones'].get(n)
        out[n] = C @ Matrix([e[i:16:4] for i in range(4)]) @ C.inverted() if e else Matrix.Identity(4)
    return out


def partway(mats, s):
    """Poza pośrednia: każdy staw obraca się o ułamek s swojego obrotu względem rodzica."""
    out = {}
    for n in BONES:
        p = PARENT[n]
        local = mats[p].inverted() @ mats[n] if p else mats[n]
        j = J[n]
        q = Quaternion().slerp(local.to_quaternion(), s)
        d = (local @ j - j) * s
        step = Matrix.Translation(j + d) @ q.to_matrix().to_4x4() @ Matrix.Translation(-j)
        out[n] = out[p] @ step if p else step
    return out


def weights(o):
    w = np.zeros((len(o.data.vertices), len(BONES)))
    index = {n: i for i, n in enumerate(BONES)}
    names = [g.name for g in o.vertex_groups]
    for v in o.data.vertices:
        for g in v.groups:
            if names[g.group] in index:
                w[v.index, index[names[g.group]]] = g.weight
    return w / np.maximum(w.sum(1, keepdims=True), 1e-9)


def rest_of(o):
    a = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get('co', a)
    return a.reshape(-1, 3)


def qmul(a, b):
    w1, x1, y1, z1 = a.T
    w2, x2, y2, z2 = b.T
    return np.stack([w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2, w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
                     w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2], 1)


def dual_quat(rest, w, mats):
    """Skórowanie kwaternionami dualnymi: stawy nie zapadają się przy mocnym zgięciu."""
    qr = np.array([tuple(mats[n].to_quaternion()) for n in BONES])
    t = np.array([(0.0, *mats[n].translation) for n in BONES])
    qd = 0.5 * qmul(t, qr)
    lead = qr[w.argmax(1)]
    sign = np.where(lead @ qr.T < 0, -1.0, 1.0)
    r, d = (w * sign) @ qr, (w * sign) @ qd
    n = np.linalg.norm(r, axis=1, keepdims=True)
    r, d = r / n, d / n
    conj = r * np.array([1, -1, -1, -1])
    move = 2 * qmul(d, conj)[:, 1:]
    p = np.concatenate([np.zeros((len(rest), 1)), rest], 1)
    return qmul(qmul(r, p), conj)[:, 1:] + move


def animated(o, name, frames):
    """Kopia siatki, która przez klucze kształtu przechodzi od pozy spoczynkowej do docelowej."""
    c = o.copy()
    c.data = o.data.copy()
    c.name = name
    for m in list(c.modifiers):
        c.modifiers.remove(m)
    scene.collection.objects.link(c)
    c.shape_key_add(name='Basis')
    for f, co in enumerate(frames, 2):
        k = c.shape_key_add(name=str(f))
        k.data.foreach_set('co', co.astype(np.float32).ravel())
        for at, value in ((f - 1, 0.0), (f, 1.0), (f + 1, 0.0 if f <= len(frames) else 1.0)):
            k.value = value
            k.keyframe_insert('value', frame=at)
    return c


def near(v, c, r):
    return max(0.0, 1 - (abs(v - c) / r) ** 2)


def jacket_pins(p):
    ax = abs(p[0])
    if ax > 0.64 or p[2] > 1.52 or (ax < 0.22 and p[2] < 1.11):
        return 1.0
    if ax > 0.25 and abs(ax - 0.463) < 0.09:
        return 0.9
    return 0.55 - 0.45 * (near(p[2], 1.14, 0.07) if ax < 0.2 else 0)


def trouser_pins(p):
    if p[2] < 0.30 or p[2] > 0.86:
        return 1.0
    if p[2] > 0.82 or abs(p[2] - 0.542) < 0.10:
        return 0.92
    return 0.55 - 0.45 * near(p[2], 0.33, 0.08)


def neighbours(o):
    e = np.array([tuple(x.vertices) for x in o.data.edges])
    return np.concatenate([e, e[:, ::-1]])


def smooth(values, edges, mask, times):
    for _ in range(times):
        total, count = np.zeros_like(values), np.zeros(len(values))
        np.add.at(total, edges[:, 0], values[edges[:, 1]])
        np.add.at(count, edges[:, 0], 1)
        values = values + (total / np.maximum(count, 1)[:, None] - values) * (0.6 * mask[:, None])
    return values


def shapes(o, pins):
    rest, w, edges = rest_of(o), weights(o), neighbours(o)
    pin = np.array([pins(p) for p in rest])
    o.shape_key_add(name='Basis')
    for name, pose in POSES.items():
        mats = skin_matrices(pose)
        steps = [partway(mats, f / FRAMES) for f in range(1, FRAMES + 1)]
        col = animated(body, 'kolizja', [dual_quat(rest_of(body), weights(body), m) for m in steps])
        col.modifiers.new('col', 'COLLISION')
        col.collision.thickness_outer = 0.004
        col.collision.cloth_friction = 8
        sim = animated(o, 'tkanina', [dual_quat(rest, w, m) for m in steps])
        g = sim.vertex_groups.new(name='pin')
        for i, v in enumerate(pin):
            g.add([i], float(v), 'REPLACE')
        c = sim.modifiers.new('cloth', 'CLOTH')
        s = c.settings
        s.quality = 7
        s.mass = 0.2
        s.air_damping = 2
        s.tension_stiffness = s.compression_stiffness = 18
        s.shear_stiffness = 8
        s.bending_stiffness = 0.8
        s.vertex_group_mass = 'pin'
        s.pin_stiffness = 2.0
        s.shrink_min = -0.02
        c.collision_settings.use_collision = True
        c.collision_settings.distance_min = 0.004
        c.collision_settings.use_self_collision = False
        c.point_cache.frame_start = 1
        c.point_cache.frame_end = FRAMES + 8
        d = pose['down']
        scene.gravity = C.to_3x3() @ V(d) * 9.81
        for f in range(1, FRAMES + 9):
            scene.frame_set(f)
            bpy.context.view_layer.update()
        ev = sim.evaluated_get(bpy.context.evaluated_depsgraph_get())
        posed = np.array([tuple(v.co) for v in ev.data.vertices])
        # biodra i siedzenie: wygładzamy kanty, które zostają po zgięciu nóg
        hips = np.clip(1 - np.abs(rest[:, 2] - 0.93) / 0.17, 0, 1) if o is trousers else np.clip(1 - (rest[:, 2] - 1.0) / 0.12, 0, 1)
        posed = smooth(posed, edges, np.ones(len(rest)), 5)  # guzy po rzadkiej siatce
        posed = smooth(posed, edges, np.minimum(hips * 1.5, 1), 16)
        # z powrotem do pozy spoczynkowej: gra nałoży na to zwykłe skórowanie liniowe
        m = np.array([mats[n] for n in BONES])
        blend = np.einsum('vb,bij->vij', w, m)
        back = np.einsum('vij,vj->vi', np.linalg.inv(blend), np.concatenate([posed, np.ones((len(rest), 1))], 1))[:, :3]
        delta = back - rest
        long = np.linalg.norm(delta, axis=1, keepdims=True)
        print('KSZTALT', o.name, name, 'max', round(float(long.max()), 3), 'srednio', round(float(long.mean()), 4))
        delta = delta * np.minimum(1, 0.14 / np.maximum(long, 1e-9))
        delta = smooth(delta, edges, np.ones(len(rest)), 6)
        k = o.shape_key_add(name=name)
        k.data.foreach_set('co', (rest + delta).astype(np.float32).ravel())
        for x in (col, sim):
            bpy.data.objects.remove(x)


shapes(jacket, jacket_pins)
shapes(trousers, trouser_pins)
scene.frame_set(1)
bpy.data.objects.remove(body)
bpy.ops.object.select_all(action='DESELECT')
for o, _ in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0][0]
bpy.ops.object.join()
suit = bpy.context.view_layer.objects.active
suit.name = 'stroj'
select(suit)
bpy.ops.object.vertex_group_limit_total(limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
suit.parent = arm
suit.modifiers.new('arm', 'ARMATURE').object = arm

# ---------- kask crossowy: osobny, ze środkiem w (0, 0, 0); gra stawia go na głowie ----------
helmet = bpy.data.objects.new('kask', None)
scene.collection.objects.link(helmet)


def place(o, mats):
    o.data.transform(Matrix.Scale(0.95, 4))
    index = [p.material_index for p in o.data.polygons]  # czyszczenie materiałów zeruje przypisania
    o.data.materials.clear()
    for name in mats:
        o.data.materials.append(MAT[name])
    o.data.polygons.foreach_set('material_index', index)
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    o.parent = helmet


# przekroje poziome: (wysokość, pół szerokości, wysunięcie w przód, w tył)
LEV = [(-0.118, 0.082, 0.140, 0.078), (-0.098, 0.098, 0.182, 0.100), (-0.068, 0.110, 0.196, 0.124), (-0.038, 0.118, 0.170, 0.138),
       (-0.010, 0.124, 0.136, 0.146), (0.025, 0.128, 0.130, 0.150), (0.058, 0.127, 0.136, 0.146), (0.090, 0.116, 0.124, 0.132),
       (0.115, 0.093, 0.096, 0.106), (0.132, 0.060, 0.060, 0.070), (0.142, 0.004, 0.004, 0.004)]


def level(z):
    i = 0
    while i < len(LEV) - 2 and z > LEV[i + 1][0]:
        i += 1
    p = [LEV[max(0, min(len(LEV) - 1, i + k))] for k in (-1, 0, 1, 2)]
    t = max(0.0, min(1.0, (z - p[1][0]) / (p[2][0] - p[1][0])))
    return [max(0.001, 0.5 * (2 * p[1][k] + (p[2][k] - p[0][k]) * t + (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k]) * t * t
            + (3 * p[1][k] - p[0][k] - 3 * p[2][k] + p[3][k]) * t ** 3)) for k in (1, 2, 3)]


def surf(th, z, out=0.0):
    """Punkt skorupy: th = 0 przód, dodatnie w lewo (+x)."""
    w, f, b = level(z)
    c, sn = math.cos(th), math.sin(th)
    low = max(0.0, min(1.0, (-z - 0.02) / 0.05))
    e = 0.85 + 0.35 * low if c > 0 else 0.85
    x = math.copysign(abs(sn) ** 0.88, sn) * (w + out)
    y = -(abs(c) ** e) * (f + out) if c > 0 else (abs(c) ** 0.85) * (b + out)
    return V((x, y, z))


def patch(name, ths, zs, pt, mats, pick=None, keep=None, thick=0.0, closed=False):
    bm = bmesh.new()
    vs = [[bm.verts.new(pt(t, z)) for t in ths] for z in zs]
    nt = len(ths)
    for j in range(len(zs) - 1):
        for i in range(nt if closed else nt - 1):
            tm = (ths[i] + (ths[(i + 1) % nt] if i + 1 < nt else 2 * math.pi + ths[0])) / 2
            zm = (zs[j] + zs[j + 1]) / 2
            tm = math.atan2(math.sin(tm), math.cos(tm))
            if keep and not keep(tm, zm):
                continue
            face = bm.faces.new((vs[j][i], vs[j][(i + 1) % nt], vs[j + 1][(i + 1) % nt], vs[j + 1][i]))
            face.material_index = pick(tm, zm) if pick else 0
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    o = link(name, bm)
    if thick:
        apply(o, 'SOLIDIFY', thickness=thick, offset=0)
    place(o, mats)
    return o


def span(a, b, n):
    return [a + (b - a) * i / n for i in range(n + 1)]


def port(th, z, a=1.22, h=0.046):
    return abs(th / a) ** 4 + abs((z - 0.018) / h) ** 4 < 1


def shell_mat(th, z):
    a = abs(th)
    if z < -0.101 or (a < 0.30 and -0.080 < z < -0.052 and int((th + 1) / 0.12) % 2 == 0):
        return 2
    if (z < -0.035 and a < 1.25 - (z + 0.1) * 3) or (a < 0.62 - (z - 0.07) * 6 and z > 0.064):
        return 1
    if (a > 1.0 and -0.075 + (a - 1.0) * 0.035 < z < -0.035 + (a - 1.0) * 0.05) or (2.75 < a <= 2.95 and z > 0.04):
        return 3
    if a > 2.95 and z > 0.04:
        return 1
    return 0


ring = [2 * math.pi * i / 144 for i in range(144)]
patch('skorupa', ring, span(-0.118, 0.142, 68), lambda t, z: surf(t, z), ['skorupa', 'front', 'czern', 'smuga'],
      pick=shell_mat, keep=lambda t, z: not port(t, z), closed=True)


def outline(a, h, n=48):
    pts = []
    for i in range(n + 1):
        u = 2 * math.pi * i / n
        cs, sn = math.cos(u), math.sin(u)
        t = math.copysign(abs(cs) ** 0.5, cs) * a
        z = 0.018 + math.copysign(abs(sn) ** 0.5, sn) * h
        if sn < 0:
            z += 0.016 * max(0.0, 1 - abs(t) / 0.28)  # wycięcie na nos
        pts.append((t, z))
    return pts


def loop_tube(name, pts, radius, mat):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = radius
    cu.bevel_resolution = 1
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (*p, 1)
    o = bpy.data.objects.new(name, cu)
    scene.collection.objects.link(o)
    select(o)
    bpy.ops.object.convert(target='MESH')
    place(bpy.context.view_layer.objects.active, [mat])


loop_tube('uszczelka', [surf(t, z, 0.001) for t, z in outline(1.22, 0.046)], 0.0065, 'czern')
loop_tube('ramka', [surf(t, z, 0.009) for t, z in outline(1.06, 0.035)], 0.0085, 'front')
loop_tube('pianka', [surf(t, z, 0.002) for t, z in outline(1.07, 0.036)], 0.0075, 'czern')


def in_lens(t, z):
    nose = 0.016 * max(0.0, 1 - abs(t) / 0.28)
    lo = z - nose if z < 0.018 else z
    return abs(t / 1.05) ** 4 + abs((lo - 0.018) / 0.034) ** 4 < 1


patch('szyba', span(-1.1, 1.1, 40), span(-0.02, 0.056, 20), lambda t, z: surf(t, z, 0.008), ['szyba'], keep=in_lens)
strap = span(1.05, 2 * math.pi - 1.05, 60)
patch('pas', strap, span(-0.002, 0.040, 3), lambda t, z: surf(t, z, 0.0085), ['pasek'], thick=0.004)
patch('paseczek', strap, span(0.014, 0.024, 1), lambda t, z: surf(t, z, 0.0115), ['front'], thick=0.002)


def peak_pt(u, t):
    base = surf(u * 1.30, 0.082 - 0.040 * u ** 4, 0.007)
    p = base + V((0, -0.118 * (1 - 0.88 * u * u) * t, 0.040 * t * (1 - u * u) + 0.012 * t * t))
    p.x = base.x * (1 - 0.10 * t) + u * 0.012 * t
    return p


us, ts = span(-1, 1, 24), span(0, 1, 8)
bm = bmesh.new()
grid = [[bm.verts.new(peak_pt(u, t)) for t in ts] for u in us]
for i in range(len(us) - 1):
    for j in range(len(ts) - 1):
        face = bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
        um, tm = (us[i] + us[i + 1]) / 2, (ts[j] + ts[j + 1]) / 2
        face.material_index = 2 if tm > 0.88 else (1 if abs(um) < 0.16 else 0)
peak = link('daszek', bm)
apply(peak, 'SOLIDIFY', thickness=0.006, offset=0)
place(peak, ['skorupa', 'front', 'czern'])
for sx in (-1, 1):
    p = surf(sx * 1.36, 0.046)
    loop_tube('sruba', [p, p + V((sx * 0.016, 0, 0))], 0.011, 'czern')

# scalamy kask w jedną siatkę
bpy.ops.object.select_all(action='DESELECT')
pieces = [o for o in scene.collection.objects if o.parent is helmet]
for o in pieces:
    o.select_set(True)
bpy.context.view_layer.objects.active = pieces[0]
bpy.ops.object.join()
bpy.context.view_layer.objects.active.name = 'skorupa_kasku'

for me in bpy.data.meshes:
    me.validate()
print('TRIS', sum(len(p.vertices) - 2 for o in scene.collection.objects if o.type == 'MESH' for p in o.data.polygons))
bpy.ops.export_scene.gltf(filepath=ROOT + '/public/models/kit.glb', export_format='GLB', export_yup=True,
                          export_animations=False, export_texcoords=False, export_normals=True,
                          export_materials='EXPORT', export_skins=True, export_morph=True, export_morph_normal=True)
