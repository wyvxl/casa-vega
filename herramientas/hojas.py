"""Hojas de la beta (beta/hojas-datos.js): una lámina de 1024 px con cuatro ramitas recortadas, para árboles, arbustos y matas.

Sale de fotos CC0 de Poly Haven. Va como texto dentro de un .js para que también cargue al abrir la página con doble clic.
Uso (desde cualquier carpeta):  python herramientas/hojas.py      Requiere numpy, scipy y Pillow. Es determinista."""
import os, io, json, base64, random, urllib.request
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
AQUI = os.path.dirname(os.path.abspath(__file__)); S = os.path.join(AQUI, 'fuentes'); T = 512

def foto(i, k):
    p = f'{S}/{i}_{k}.png'
    if not os.path.exists(p):
        os.makedirs(S, exist_ok=True); op = urllib.request.build_opener(); op.addheaders = [('User-Agent', 'casa-texturas/1.0')]
        f = json.load(op.open('https://api.polyhaven.com/files/' + i, timeout=20))[k]['1k']
        with op.open((f.get('png') or f['jpg'])['url'], timeout=30) as r, open(p, 'wb') as o: o.write(r.read())
    return Image.open(p).convert('RGB')
def recortes(i, kd, ka, menor, lleno=.3):
    """Cada hoja suelta de la lámina, como imagen con transparencia."""
    c = np.asarray(foto(i, kd)).astype(np.float32) / 255; a = np.asarray(foto(i, ka).resize((c.shape[1], c.shape[0])))[..., 0] / 255.
    lab, n = ndimage.label(ndimage.binary_opening(a > .5, iterations=3)); out = []
    for k, sl in enumerate(ndimage.find_objects(lab), 1):
        m = lab[sl] == k
        if m.sum() < menor or m.mean() < lleno or m.sum() > 90000: continue
        out.append(np.dstack([c[sl], m.astype(np.float32)]))
    return out
def tinta(h, g, k):
    """Lleva la hoja al verde g conservando sus vetas."""
    h = h.copy(); m = h[..., 3] > .5; p = h[..., :3][m].mean(0); h[..., :3] = np.clip((h[..., :3] / p - 1) * .8 + 1, .3, 1.9) * (p * (1 - k) + np.array(g) * k); return h
def pil(h): return Image.fromarray((np.clip(h, 0, 1) * 255).astype(np.uint8), 'RGBA')
def pegar(L, im, x, y, ang, largo, luz):
    """Pega la hoja con el peciolo en (x, y), apuntando a ang (0 = arriba, en grados)."""
    e = largo / im.height; w = max(2, int(im.width * e)); h = max(2, int(im.height * e)); q = im.resize((w, h), Image.LANCZOS)
    b = np.asarray(q).astype(np.float32); b[..., :3] *= luz; q = Image.fromarray(np.clip(b, 0, 255).astype(np.uint8), 'RGBA')
    D = 2 * int(np.hypot(w, h)) + 4; c = Image.new('RGBA', (D, D)); c.paste(q, (D // 2 - w // 2, D // 2 - h)); c = c.rotate(-ang, Image.BICUBIC)
    L.paste(Image.alpha_composite(L.crop((int(x) - D // 2, int(y) - D // 2, int(x) - D // 2 + D, int(y) - D // 2 + D)), c), (int(x) - D // 2, int(y) - D // 2))
def ramita(hojas, sem, ramas, porRama, largo):
    """Ramita en abanico, redonda y tupida: las hojas de encima, más claras."""
    r = random.Random(sem); G = T + 2 * largo; L = Image.new('RGBA', (G, G)); todo = []
    for b in range(ramas):
        a = (b / (ramas - 1) - .5) * 250 + r.uniform(-6, 6); x, y = G / 2, largo + T * .62; paso = T * r.uniform(.4, .47) * (1.12 if abs(a) < 80 else .8) / porRama
        for i in range(porRama):
            x += np.sin(np.radians(a)) * paso; y -= np.cos(np.radians(a)) * paso; a += r.uniform(-9, 9)
            todo += [(x, y, a + l * r.uniform(30, 75), largo * r.uniform(.8, 1.1)) for l in (-1, 1)]
        todo.append((x, y, a, largo * .9))
    r.shuffle(todo)
    for i, (x, y, a, l) in enumerate(todo): pegar(L, r.choice(hojas), x, y, a, l, .42 + .7 * i / len(todo) + r.uniform(-.06, .06))
    return L.crop(L.getbbox()).resize((T - 8, T - 8), Image.LANCZOS)
def zacate(sem, n):
    """Mata de zacate: hojas delgadas y curvas dibujadas, verdes con alguna seca."""
    r = random.Random(sem); K = 3; L = Image.new('RGBA', (T * K, T * K)); g = ImageDraw.Draw(L)
    for i in range(n):
        x0, h, dob, w = r.uniform(.25, .75) * T * K, r.uniform(.4, .95) * T * K, r.uniform(-.3, .3) * T * K, r.uniform(4, 8) * K; seca = r.random() < .16; base = np.array((165, 146, 88) if seca else (r.randint(70, 104), r.randint(108, 138), r.randint(36, 52)), float) * (.55 + .5 * i / n)
        P = [(x0 + dob * t * t, (1 - h / (T * K) * (t - .18 * t * t * abs(dob) / (T * K) * 3)) * T * K) for t in np.linspace(0, 1, 15)]
        for j in range(14):
            q0, q1 = w * (1 - (j / 14) ** 1.6), w * (1 - ((j + 1) / 14) ** 1.6); (xa, ya), (xb, yb) = P[j], P[j + 1]
            g.polygon([(xa - q0, ya), (xa + q0, ya), (xb + q1, yb), (xb - q1, yb)], fill=tuple(int(v) for v in np.clip(base * (.45 + .65 * j / 13), 0, 255)) + (255,))
    return L.resize((T, T), Image.LANCZOS)
def cierra(L):
    """Extiende el color de las hojas bajo lo transparente: sin esto los bordes salen negros de lejos."""
    a = np.asarray(L).astype(np.float32); m = a[..., 3] > 100; i = ndimage.distance_transform_edt(~m, return_distances=False, return_indices=True)
    a[..., :3] = a[..., :3][tuple(i)]; return Image.fromarray(a.astype(np.uint8), 'RGBA')

if __name__ == '__main__':
    ancha = [pil(tinta(h, g, .75)) for h in recortes('island_tree_02', 'leaves_diff', 'leaves_alpha', 4000) for g in ((.19, .30, .085), (.23, .34, .10))]
    chica = [pil(tinta(h, g, .8)) for h in recortes('island_tree_02', 'leaves_diff', 'leaves_alpha', 4000) for g in ((.24, .36, .10), (.31, .42, .13))]
    mano = [pil(tinta(h, (.17, .31, .09), .6)) for h in recortes('pachira_aquatica_01', 'leaves_diff', 'leaves_alpha', 8000, .2)]
    A = Image.new('RGBA', (2 * T, 2 * T))
    for k, im in enumerate((ramita(ancha, 1, 11, 4, 124), ramita(chica, 2, 13, 5, 84))): q = Image.new('RGBA', (T, T)); q.paste(im, (4, 4)); A.paste(cierra(q), (k * T, 0))
    m = mano[0].rotate(-24, Image.BICUBIC, expand=True); m = m.crop(m.getbbox()); e = (T - 24) / max(m.size); m = m.resize((int(m.width * e), int(m.height * e)), Image.LANCZOS); q = Image.new('RGBA', (T, T)); q.paste(m, ((T - m.width) // 2, T - m.height - 6)); A.paste(cierra(q), (0, T))
    A.paste(cierra(zacate(5, 60)), (T, T)); b = io.BytesIO(); A.save(b, 'WEBP', quality=80, alpha_quality=70, method=6, exact=True)
    with open(f'{AQUI}/../beta/hojas-datos.js', 'w', newline='\n') as o: o.write('/* Lámina de hojas. La genera herramientas/hojas.py con fotos CC0 de Poly Haven; no se edita a mano */\nwindow.HOJAS="data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode() + '";\n')
    print(len(b.getvalue()) // 1024, 'KB')
    if os.environ.get('VER'): f = Image.new('RGBA', A.size, '#7aa0c8'); f.alpha_composite(A); f.convert('RGB').save(os.environ['VER'])
