"""Calques du hero Steam de The Elder Scrolls V: Skyrim, application 72850."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import cv2
import numpy as np
from card_kit import Card

card = Card(__file__)
matte = card.matte()
left = card.poly([(500,300),(662,300),(662,330),(612,400),(632,620),(500,620)], 0.6)
bow, hero = matte * left, card.islands(matte * (1 - left))
# L'ombre qui entoure le casque appartient au décor : le trou serre la silhouette.
hole = card.grow(matte, 7)
background = card.sky(card.rgb, hole)
card.check(background, hole)
card.layer("bow.png", "Arc", bow, card.clean(matte), crop=True)
card.layer("hero.png", "Enfant de dragon", hero, np.where(hero[..., None] > 0.97, card.rgb, card.solve(background, hero)))
card.vfx("mist.png", "Brume", card.poly([(480,220),(700,120),(960,60),(1240,110),(1480,330),(1600,560),(1600,640),(420,640)], 60), background)
card.finish(background)
