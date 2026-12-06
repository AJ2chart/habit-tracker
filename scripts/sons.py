"""Fabrique les sons embarqués des notifications d'intervalles (bip) et de méditation (gong).

Lancer : python3 scripts/sons.py  → assets/sounds/bip.wav et gong.wav (mono, 22 kHz, 16 bits).
"""
import math
import struct
import wave

RATE = 22050


def write(path, samples):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32000)) for s in samples))


def bip():
    n = int(RATE * 0.35)
    # Deux tons courts (aigu puis plus aigu), attaques et fins adoucies pour éviter les clics.
    out = []
    for i in range(n):
        t = i / RATE
        f = 880 if t < 0.15 else 1320
        local = t if t < 0.15 else t - 0.2
        env = 0 if 0.15 <= t < 0.2 else min(1, local / 0.01) * min(1, (0.15 - local) / 0.03)
        out.append(0.8 * env * math.sin(2 * math.pi * f * t))
    return out


def gong():
    n = int(RATE * 3.0)
    partials = [(196, 1.0, 1.2), (392, 0.5, 0.9), (588, 0.3, 0.6), (784, 0.2, 0.45)]
    return [
        0.6 * min(1, (i / RATE) / 0.005) * sum(a * math.exp(-(i / RATE) / d) * math.sin(2 * math.pi * f * i / RATE) for f, a, d in partials)
        for i in range(n)
    ]


write("assets/sounds/bip.wav", bip())
write("assets/sounds/gong.wav", gong())
