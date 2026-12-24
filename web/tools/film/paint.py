"""Paints the pictures the scene needs: leaf shadows and the window. Only Pillow."""
import math, random
from PIL import Image, ImageDraw, ImageFilter
def leaves(name, n, size, seed, blur):
    random.seed(seed); S = 2048; im = Image.new('L', (S * 2, S * 2), 0); d = ImageDraw.Draw(im)
    def leaf(x, y, a, l):
        pts = []
        for i in range(13): t = i / 12; pts.append((x + math.cos(a) * l * t - math.sin(a) * l * .24 * math.sin(math.pi * t ** .8), y + math.sin(a) * l * t + math.cos(a) * l * .24 * math.sin(math.pi * t ** .8)))
        for i in range(13): t = 1 - i / 12; pts.append((x + math.cos(a) * l * t + math.sin(a) * l * .24 * math.sin(math.pi * t ** .8), y + math.sin(a) * l * t - math.cos(a) * l * .24 * math.sin(math.pi * t ** .8)))
        d.polygon(pts, fill=255)
    for _ in range(n):
        x, y, a = random.uniform(-.1, 1.1) * S * 2, random.uniform(-.15, .75) * S * 2, random.uniform(.2, 1.5); w = 15
        for step in range(random.randint(16, 30)):
            nx, ny = x + math.cos(a) * 58, y + math.sin(a) * 58; d.line([x, y, nx, ny], fill=255, width=int(max(3, w))); w *= .93
            for side in (-1, 1): leaf(nx, ny, a + side * random.uniform(.5, 1.1), size * random.uniform(.7, 1.25))
            x, y = nx, ny; a += random.uniform(-.17, .2)
    im.resize((S, S), Image.LANCZOS).filter(ImageFilter.GaussianBlur(blur)).save(f'in/{name}.png')
def window():
    S = 2048; im = Image.new('L', (S, S), 0); d = ImageDraw.Draw(im); d.rectangle([500, 60, 1550, 1990], fill=255); d.rectangle([1002, 0, 1048, S], fill=0)
    im.filter(ImageFilter.GaussianBlur(8)).save('in/sash.png')
leaves('leaves-near', 10, 132, 5, 6); leaves('leaves-far', 15, 86, 9, 11); window()
