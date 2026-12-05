#!/usr/bin/env python3
"""
Kurzanleitung der Redaktion als PDF zum Ausdrucken (für den Vorstand und neue Redakteure).

Die Texte kommen aus tools/redaktion/anleitungen.json – dieselben, die in der Redaktion unter
„Anleitungen“ stehen. Nach einer Änderung dort einfach neu erzeugen:

    python3 scripts/kurzanleitung.py

Ergebnis: tools/redaktion/Kurzanleitung-Redaktion.pdf (wird beim Bauen in die Redaktion kopiert).
"""

import json
import re
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.fonts import addMapping
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph

ROOT = Path(__file__).resolve().parent.parent
QUELLE = ROOT / 'tools/redaktion/anleitungen.json'
ZIEL = ROOT / 'tools/redaktion/Kurzanleitung-Redaktion.pdf'
verein = json.loads((ROOT / 'data/verein.json').read_text(encoding='utf-8'))
anleitungen = json.loads(QUELLE.read_text(encoding='utf-8'))['anleitungen']

GRUEN = HexColor('#1d4a3a')
GRUEN_HELL = HexColor('#dfeae3')
SAND = HexColor('#c4553a')
TINTE = HexColor('#18221d')
GRAU = HexColor('#66716a')
LINIE = HexColor('#c9c1b2')


def schrift(name, datei):
    for ordner in ('/usr/share/fonts/truetype/crosextra', '/usr/share/fonts/truetype/poppins', '/usr/share/fonts/truetype', '/usr/share/fonts'):
        for p in Path(ordner).rglob(datei) if Path(ordner).exists() else []:
            pdfmetrics.registerFont(TTFont(name, str(p)))
            return name
    return None


TEXT = schrift('Text', 'Carlito-Regular.ttf') or 'Helvetica'
TEXT_FETT = schrift('TextFett', 'Carlito-Bold.ttf') or 'Helvetica-Bold'
TITEL = schrift('Titel', 'Poppins-Bold.ttf') or 'Helvetica-Bold'
addMapping(TEXT, 0, 0, TEXT)
addMapping(TEXT, 1, 0, TEXT_FETT)

B, H = A4
RAND = 18 * mm
BREITE = B - 2 * RAND
schritt_stil = ParagraphStyle('schritt', fontName=TEXT, fontSize=10.2, leading=13.6, textColor=TINTE)
WAPPEN = ROOT / 'scripts/wappen-hell.png'


def text(s):
    """„…“ → fett, damit Knopf-Namen auffallen; HTML-Zeichen schützen."""
    s = s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
    return re.sub(r'„([^“]{1,40})“', r'„<b>\1</b>“', s)


def kopf(c, seite):
    c.setFillColor(GRUEN)
    c.rect(0, H - 26 * mm, B, 26 * mm, stroke=0, fill=1)
    d = 15 * mm
    c.drawImage(str(WAPPEN), RAND, H - 13 * mm - d * 165 / 174 / 2, d, d * 165 / 174, mask='auto')
    c.setFillColor(white)
    c.setFont(TITEL, 15)
    c.drawString(RAND + 19 * mm, H - 12.5 * mm, 'Redaktion – Kurzanleitung')
    c.setFont(TEXT, 9.5)
    c.drawString(RAND + 19 * mm, H - 18 * mm, f"{verein['name']} · {verein['abteilung']}")
    c.setStrokeColor(LINIE)
    c.setLineWidth(0.5)
    c.line(RAND, 13 * mm, B - RAND, 13 * mm)
    c.setFont(TEXT, 7.8)
    c.setFillColor(GRAU)
    c.drawString(RAND, 9 * mm, f"{verein['url'].replace('https://', '')}/admin  ·  Anmelden mit E-Mail/Benutzername und eigenem Passwort")
    c.drawRightString(B - RAND, 9 * mm, f'Seite {seite}')


def main():
    c = canvas.Canvas(str(ZIEL), pagesize=A4)
    c.setTitle('Redaktion – Kurzanleitung · BSG Stahl Tennis')
    c.setAuthor(verein['name'])
    seite = 1
    kopf(c, seite)
    y = H - 36 * mm
    # Einleitung
    intro = Paragraph(
        'Die Redaktion ist aufgebaut wie die Website: links das Menü, in der Mitte die Bausteine der Seite, rechts eine Live-Vorschau. '
        'Nach dem Anmelden zeigt die <b>Übersicht</b>, was Sie tun können und was gerade ansteht. <b>Speichern</b> bringt die Änderung sofort auf die Website.',
        ParagraphStyle('intro', parent=schritt_stil, fontSize=10.6, leading=14.5),
    )
    _, h = intro.wrap(BREITE, 200)
    intro.drawOn(c, RAND, y - h)
    y -= h + 7 * mm

    for a in anleitungen:
        # Platz für Überschrift + Schritte vorausberechnen (nicht über den Seitenrand)
        teile = [Paragraph(text(s), schritt_stil) for s in a['schritte']]
        hoehen = [p.wrap(BREITE - 10 * mm, 500)[1] for p in teile]
        noetig = 11 * mm + sum(hoehen) + len(teile) * 2.2 * mm
        if y - noetig < 20 * mm:
            c.showPage()
            seite += 1
            kopf(c, seite)
            y = H - 36 * mm
        c.setFillColor(GRUEN_HELL)
        c.roundRect(RAND, y - 8 * mm, BREITE, 8 * mm, 2 * mm, stroke=0, fill=1)
        c.setFillColor(GRUEN)
        c.setFont(TITEL, 11)
        c.drawString(RAND + 4 * mm, y - 5.6 * mm, a['titel'])
        y -= 11.5 * mm
        for i, (p, h) in enumerate(zip(teile, hoehen), 1):
            c.setFillColor(SAND)
            c.circle(RAND + 3 * mm, y - 2 * mm, 2.6 * mm, stroke=0, fill=1)
            c.setFillColor(white)
            c.setFont(TEXT_FETT, 8.5)
            c.drawCentredString(RAND + 3 * mm, y - 3 * mm, str(i))
            p.drawOn(c, RAND + 9 * mm, y - h)
            y -= h + 2.2 * mm
        y -= 4 * mm
    c.save()
    print(f'✔ {ZIEL.relative_to(ROOT)} ({seite} Seiten)')


if __name__ == '__main__':
    main()
