"""Gera build/gelae.ico (cubo de gelo), igual ao web/icone.svg. Rodar só se mudar o desenho: python build/gera_icone.py"""
import os

from PIL import Image, ImageDraw

PETROLEO, GELO, AZUL, CLARO = (7, 48, 63), (111, 211, 245), (42, 155, 214), (234, 248, 254)
S = 1024
k = S / 64


def face(d, pontos, cor):
    pts = [(x * k, y * k) for x, y in pontos]
    d.polygon(pts, fill=cor)
    d.line(pts + [pts[0]], fill=PETROLEO, width=int(2.4 * k), joint="curve")


img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(14 * k), fill=PETROLEO)
face(d, [(13.81, 22), (32, 32.5), (32, 53.5), (13.81, 43)], GELO)
face(d, [(32, 32.5), (50.19, 22), (50.19, 43), (32, 53.5)], AZUL)
face(d, [(32, 11.5), (50.19, 22), (32, 32.5), (13.81, 22)], CLARO)
img = img.resize((256, 256), Image.LANCZOS)
destino = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gelae.ico")
img.save(destino, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print(destino)
