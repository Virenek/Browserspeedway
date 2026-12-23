"""
Drzewa wokół stadionu: public/textures/trees.webp (własna praca, budowana od zera).

  blender -b --python scripts/trees.py

Każde drzewo ma prawdziwe gałęzie i liście (pędy rosną ku punktom rozrzuconym w koronie), ale do gry
trafia tylko jego obraz: jedna komórka arkusza 4 × 2. Światło jest rozproszone z góry, bo słońce
dokłada gra (src/render/trees.ts). Kolejność i wysokości z KINDS muszą się zgadzać z HEIGHTS w tamtym pliku.
"""
import math
import os
import sys

import bpy
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'textures', 'trees.webp')
CELL = 320
COLS, ROWS = 4, 2
SAMPLES = 48


def lobes(rng, height, width, base, count, squash=0.75):
    """Korona z kilku nierównych brył, żeby obrys miał wcięcia i prześwity."""
    out = [(np.array([0, 0, base + (height - base) * 0.5]), np.array([width * 0.3, width * 0.3, (height - base) * 0.36]))]
    for i in range(count):
        t = (i + rng.random()) / count
        z = base + (height - base) * (0.12 + 0.76 * t)
        reach = width * 0.5 * math.sin(math.pi * min(1, 0.22 + 0.72 * t)) * (0.62 + 0.3 * rng.random())
        a = i * 2.4 + rng.random() * 0.9
        r = width * (0.13 + 0.09 * rng.random())
        out.append((np.array([math.cos(a) * reach, math.sin(a) * reach, z]), np.array([r, r, r * squash])))
    return out


def scatter(rng, shapes, count):
    volume = np.array([np.prod(r) for _, r in shapes]) ** 0.7
    which = rng.choice(len(shapes), count, p=volume / volume.sum())
    d = rng.normal(size=(count, 3))
    d /= np.linalg.norm(d, axis=1)[:, None]
    d *= rng.random(count)[:, None] ** 0.28  # gęściej przy powierzchni bryły
    c = np.array([s[0] for s in shapes])[which]
    r = np.array([s[1] for s in shapes])[which]
    return c + d * r


def grow(rng, targets, trunk, step=0.3, reach=4.0, kill=0.5):
    """Kolonizacja przestrzeni: pędy rosną w stronę najbliższych wolnych punktów."""
    nodes = [np.array([math.sin(z * 0.6) * 0.08, math.cos(z * 0.5) * 0.08, z]) for z in np.arange(0, trunk, step)]
    parent = [-1] + list(range(len(nodes) - 1))
    left = targets
    # z pnia odchodzi tylko część pędów, inaczej dolne gałęzie układają się jak szczeble drabiny
    bare = np.nonzero(rng.random(len(nodes)) < 0.72)[0][:-1]
    for _ in range(90):
        if len(left) < 20:
            break
        at = np.array(nodes)
        d = np.linalg.norm(left[:, None] - at[None], axis=2)
        d[:, bare] = 1e9
        near = d.argmin(1)
        dist = d[np.arange(len(left)), near]
        pull = {}
        for i in np.nonzero(dist < reach)[0]:
            v = left[i] - at[near[i]]
            pull.setdefault(near[i], []).append(v / np.linalg.norm(v))
        if not pull:
            reach *= 1.5
            continue
        for n, vs in pull.items():
            v = np.sum(vs, axis=0) + rng.normal(size=3) * 0.25
            nodes.append(at[n] + v / np.linalg.norm(v) * step)
            parent.append(int(n))
        at = np.array(nodes[-len(pull):])
        left = left[np.linalg.norm(left[:, None] - at[None], axis=2).min(1) > kill]
    nodes = np.array(nodes)
    parent = np.array(parent)
    weight = np.ones(len(nodes))
    for i in range(len(nodes) - 1, 0, -1):
        weight[parent[i]] += weight[i]
    return nodes, parent, weight


def tubes(nodes, parent, weight, thick, sides=5):
    """Gałęzie jako graniastosłupy zwężające się ku końcom."""
    keep = np.nonzero((parent >= 0) & (weight > 2))[0]
    a, b = nodes[parent[keep]], nodes[keep]
    ra = thick * (weight[parent[keep]] / weight[0]) ** 0.42
    rb = thick * (weight[keep] / weight[0]) ** 0.42
    ra = np.minimum(ra, rb * 1.5)
    d = b - a
    d /= np.linalg.norm(d, axis=1)[:, None]
    side = np.cross(d, np.array([0.3, 0.9, 0.2]))
    side /= np.linalg.norm(side, axis=1)[:, None]
    up = np.cross(d, side)
    verts, faces = [], []
    for k in range(sides):
        t = 2 * math.pi * k / sides
        o = side * math.cos(t) + up * math.sin(t)
        verts += [a + o * ra[:, None], b + o * rb[:, None]]
    n = len(keep)
    verts = np.concatenate(verts)
    i = np.arange(n)
    for k in range(sides):
        m = (k + 1) % sides
        faces.append(np.stack([i + 2 * k * n, i + 2 * m * n, i + (2 * m + 1) * n, i + (2 * k + 1) * n], 1))
    return verts, np.concatenate(faces)


def leaves(rng, centres, per, spread, size, droop=0.0, narrow=0.55):
    c = np.repeat(centres, per, 0) + rng.normal(size=(len(centres) * per, 3)) * spread
    n = len(c)
    axis = rng.normal(size=(n, 3)) + np.array([0, 0, -droop])
    axis /= np.linalg.norm(axis, axis=1)[:, None]
    side = np.cross(axis, rng.normal(size=(n, 3)) + np.array([0, 0, 1.2]))
    side /= np.linalg.norm(side, axis=1)[:, None]
    s = size * (0.7 + 0.6 * rng.random(n))[:, None]
    verts = np.concatenate([c - axis * s * 0.5, c + side * s * narrow * 0.5, c + axis * s * 0.5, c - side * s * narrow * 0.5])
    i = np.arange(n)
    return verts, np.stack([i, i + n, i + 2 * n, i + 3 * n], 1), n


def mesh(name, verts, faces, material, tint=None):
    m = bpy.data.meshes.new(name)
    m.from_pydata(verts.tolist(), [], faces.tolist())
    if tint is not None:
        attr = m.attributes.new('tint', 'FLOAT', 'FACE')
        attr.data.foreach_set('value', tint.astype(np.float32))
    m.materials.append(material)
    o = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(o)
    return o


def leaf_material(name, dark, light):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out = t.nodes.new('ShaderNodeOutputMaterial')
    mix = t.nodes.new('ShaderNodeMixShader')
    mix.inputs[0].default_value = 0.35
    a, b = t.nodes.new('ShaderNodeBsdfDiffuse'), t.nodes.new('ShaderNodeBsdfTranslucent')
    ramp = t.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (*dark, 1)
    ramp.color_ramp.elements[1].color = (*light, 1)
    tint = t.nodes.new('ShaderNodeAttribute')
    tint.attribute_name = 'tint'
    t.links.new(tint.outputs['Fac'], ramp.inputs[0])
    for s in (a, b):
        t.links.new(ramp.outputs[0], s.inputs['Color'])
    t.links.new(a.outputs[0], mix.inputs[1])
    t.links.new(b.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs['Surface'])
    return m


def bark(name, colour):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    s, out = t.nodes.new('ShaderNodeBsdfDiffuse'), t.nodes.new('ShaderNodeOutputMaterial')
    s.inputs['Color'].default_value = (*colour, 1)
    t.links.new(s.outputs[0], out.inputs['Surface'])
    return m


def broadleaf(seed, height, width, base, thick, dark, light, trunk, count=9, points=1500, per=55, size=0.17, spread=0.27, droop=0.3):
    rng = np.random.default_rng(seed)
    targets = scatter(rng, lobes(rng, height, width, base, count), points)
    nodes, parent, weight = grow(rng, targets, base + (height - base) * 0.2)
    v, f = tubes(nodes, parent, weight, thick)
    mesh('pien', v, f, bark('kora', trunk))
    tips = nodes[(weight <= 5) & (nodes[:, 2] > base * 0.8)]
    v, f, n = leaves(rng, tips, per, spread, size, droop)
    # odcień: kępami, a do tego każdy liść trochę inny
    clump = np.repeat(rng.random(len(tips)), per)
    mesh('liscie', v, f, leaf_material('lisc', dark, light), np.clip(clump * 0.55 + rng.random(n) * 0.45, 0, 1))


def spruce(seed, height, width, dark, light):
    rng = np.random.default_rng(seed)
    centres, verts, faces = [], [], []
    z = height * 0.05
    while z < height * 0.985:
        t = z / height
        length = width * 0.5 * (1 - t) ** 0.82 + 0.12
        for k in range(8):
            a = 2 * math.pi * (k + rng.random()) / 8
            reach = length * (0.72 + 0.38 * rng.random())
            steps = max(2, int(reach / 0.16))
            s = np.linspace(0.12, 1, steps)
            # gałąź opada, a na końcu unosi się lekko
            drop = -0.42 * reach * s + 0.2 * reach * s**2
            row = np.stack([np.cos(a) * reach * s, np.sin(a) * reach * s, z + drop], 1)
            centres.append(row)
        z += 0.34 + 0.2 * (1 - t)
    centres = np.concatenate(centres)
    v, f, n = leaves(rng, centres, 15, 0.13, 0.3, 1.1, 0.24)
    radial = np.linalg.norm(centres[:, :2], axis=1)
    tint = np.repeat(np.clip(radial / (width * 0.5), 0, 1), 15) * 0.5 + rng.random(n) * 0.5
    mesh('igly', v, f, leaf_material('igla', dark, light), tint)
    nodes = np.array([[0, 0, q] for q in np.linspace(0, height * 0.97, 40)])
    v, f = tubes(nodes, np.arange(-1, 39), np.linspace(200, 3, 40), 0.17)
    mesh('pien', v, f, bark('kora', (0.09, 0.06, 0.045)))


def pine(seed, height, width, base, dark, light):
    rng = np.random.default_rng(seed)
    shapes = lobes(rng, height, width, base, 11, 0.42)
    nodes, parent, weight = grow(rng, scatter(rng, shapes, 1100), base + (height - base) * 0.5, 0.34, 5, 0.6)
    v, f = tubes(nodes, parent, weight, 0.2)
    mesh('pien', v, f, bark('kora', (0.2, 0.1, 0.055)))
    tips = nodes[(weight <= 4) & (nodes[:, 2] > base * 0.85)]
    v, f, n = leaves(rng, tips, 110, 0.19, 0.24, -0.4, 0.14)
    mesh('igly', v, f, leaf_material('igla', dark, light), np.clip(np.repeat(rng.random(len(tips)), 110) * 0.5 + rng.random(n) * 0.5, 0, 1))


BROWN = (0.1, 0.075, 0.055)
# (wysokość w metrach, budowa); komórka jest kwadratem o boku tej wysokości
KINDS = [
    (13, lambda: broadleaf(3, 12.7, 10.6, 1.7, 0.27, (0.028, 0.06, 0.018), (0.1, 0.165, 0.05), BROWN, 13, 2300)),
    (12, lambda: broadleaf(8, 11.7, 9.2, 1.3, 0.24, (0.04, 0.08, 0.022), (0.145, 0.205, 0.065), BROWN, 12, 2000)),
    (15, lambda: broadleaf(17, 14.7, 9.4, 1.8, 0.29, (0.022, 0.05, 0.019), (0.08, 0.135, 0.048), BROWN, 15, 2500)),
    (13, lambda: broadleaf(21, 12.7, 6.4, 1.6, 0.13, (0.05, 0.085, 0.026), (0.17, 0.215, 0.08), (0.42, 0.4, 0.37), 12, 1600, 46, 0.14, 0.27, 1.2)),
    (16, lambda: spruce(5, 15.7, 7.4, (0.013, 0.03, 0.018), (0.05, 0.085, 0.045))),
    (15, lambda: pine(9, 14.7, 7.8, 6.2, (0.022, 0.045, 0.026), (0.085, 0.12, 0.06))),
    (11, lambda: broadleaf(35, 10.7, 9.4, 1.0, 0.2, (0.05, 0.078, 0.022), (0.17, 0.2, 0.062), BROWN, 12, 2000)),
    (10, lambda: broadleaf(44, 7.6, 9.6, -0.6, 0.12, (0.034, 0.066, 0.02), (0.12, 0.17, 0.052), BROWN, 12, 2400)),  # krzak; w grze o połowę niższy
]


def setup():
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.get_devices()
    kinds = {d.type for d in prefs.devices}
    for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL'):
        if kind in kinds:
            prefs.compute_device_type = kind
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = 'GPU'
            break
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = False
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.max_bounces = 6
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = CELL
    scene.render.filter_size = 1.1
    scene.view_settings.view_transform = 'Standard'
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    world = bpy.data.worlds.new('niebo')
    scene.world = world
    world.use_nodes = True
    tree = world.node_tree
    tree.nodes.clear()
    sky, out = tree.nodes.new('ShaderNodeBackground'), tree.nodes.new('ShaderNodeOutputWorld')
    sky.inputs[0].default_value = (0.9, 0.95, 1, 1)
    sky.inputs[1].default_value = 0.6
    tree.links.new(sky.outputs[0], out.inputs[0])
    sun = bpy.data.objects.new('slonce', bpy.data.lights.new('slonce', 'SUN'))
    sun.data.energy = 4.2
    sun.data.angle = math.radians(35)
    sun.rotation_euler = (math.radians(32), 0, 0)  # z góry i trochę od strony patrzącego
    bpy.context.collection.objects.link(sun)
    camera = bpy.data.objects.new('kamera', bpy.data.cameras.new('kamera'))
    camera.data.type = 'ORTHO'
    camera.rotation_euler = (math.radians(90), 0, 0)
    bpy.context.collection.objects.link(camera)
    scene.camera = camera
    return scene, camera


def main():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    scene, camera = setup()
    keep = set(bpy.data.objects)
    atlas = np.zeros((CELL * ROWS, CELL * COLS, 4), np.float32)
    temp = os.path.join(bpy.app.tempdir, 'drzewo.png')
    for k, (height, build) in enumerate(KINDS):
        build()
        camera.location = (0, -60, height / 2)
        camera.data.ortho_scale = height
        scene.render.filepath = temp
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(temp, check_existing=False)
        px = np.array(image.pixels[:], np.float32).reshape(CELL, CELL, 4)
        # brzeg komórki pusty, żeby sąsiedzi nie przeciekali w mipmapach
        px[-3:], px[:, :3], px[:, -3:] = 0, 0, 0
        col, row = k % COLS, k // COLS
        y = (ROWS - 1 - row) * CELL
        atlas[y:y + CELL, col * CELL:(col + 1) * CELL] = px
        print('drzewo', k, 'pokrycie', round(float((px[..., 3] > 0.5).mean()), 3), flush=True)
        bpy.data.images.remove(image)
        for o in set(bpy.data.objects) - keep:
            bpy.data.objects.remove(o)
    out = bpy.data.images.new('drzewa', CELL * COLS, CELL * ROWS, alpha=True)
    out.pixels = atlas.ravel()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.quality = 80
    scene.render.resolution_x, scene.render.resolution_y = CELL * COLS, CELL * ROWS
    out.save_render(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else OUT, scene=scene)


main()
