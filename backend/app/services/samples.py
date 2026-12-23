"""Sample product master PDF used by the import screen and tests."""
import io

import fitz
from PIL import Image, ImageDraw

from app.core.vendor import font_path
from app.services.products import KEYS, SAMPLES


def sample_image(index):
    colors = ['#d7c6b6','#e6ddc7','#d5e6e4','#e6d4eb','#cbdcf3','#e1d5cc']
    image = Image.new('RGB', (180, 160), colors[index])
    draw = ImageDraw.Draw(image)
    if index == 0:
        draw.ellipse((45,35,135,130),fill='#8e6f59'); draw.ellipse((38,24,75,61),fill='#8e6f59'); draw.ellipse((105,24,142,61),fill='#8e6f59'); draw.ellipse((70,70,77,77),fill='white'); draw.ellipse((103,70,110,77),fill='white')
    elif index == 1:
        draw.rounded_rectangle((48,50,132,140),radius=8,fill='#faf8ef'); draw.arc((66,15,114,80),180,360,fill='#9b8b71',width=6)
    elif index == 2:
        draw.rounded_rectangle((43,45,119,130),radius=12,fill='white'); draw.arc((95,53,151,110),270,90,fill='white',width=10)
    elif index == 3:
        draw.rounded_rectangle((42,28,135,135),radius=10,fill='#fff8fd'); draw.polygon([(89,39),(100,65),(128,68),(106,86),(112,115),(89,99),(65,115),(72,86),(51,68),(79,65)],fill='#a77fc0')
    elif index == 4:
        draw.ellipse((46,22,134,110),fill='#eef7ff',outline='#789dc9',width=5); draw.rectangle((58,109,122,132),fill='#6c85ad'); draw.polygon([(65,100),(87,55),(114,100)],fill='#89b8a6')
    else:
        draw.rounded_rectangle((39,47,141,130),radius=12,fill='#f6f0e8'); draw.line((46,63,134,63),fill='#9c8c80',width=4)
    out = io.BytesIO(); image.save(out, format='PNG'); return out.getvalue()


def sample_pdf():
    doc = fitz.open()
    for i, values in enumerate(SAMPLES):
        page = doc.new_page(width=595, height=842)
        page.insert_font(fontname='korean', fontfile=str(font_path()))
        page.insert_text((42, 48), 'LABEL MASTER / SAMPLE', fontname='helv', fontsize=18)
        page.insert_image(fitz.Rect(400,80,550,213),stream=sample_image(i))
        for n,(key,value) in enumerate(zip(KEYS,values)):
            page.insert_text((45, 100+n*36), f'{key}: {value}', fontname='korean', fontsize=12)
    data=doc.tobytes(garbage=4,deflate=True); doc.close(); return data
