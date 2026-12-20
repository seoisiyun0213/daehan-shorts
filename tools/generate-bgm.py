#!/usr/bin/env python3
"""대한쇼츠 스튜디오 내장 BGM 3종을 만드는 스크립트 (외부 음원 저작권 없이 직접 합성).
calm: 잔잔한 패드 코드
bright: 밝고 경쾌한 아르페지오
cinematic: 웅장한 저음 + 리듬
"""
import numpy as np
import wave
import sys
import os

SR = 44100


def note_hz(midi):
    return 440.0 * (2 ** ((midi - 69) / 12.0))


def env_adsr(n, a=0.02, d=0.1, s=0.7, r=0.15):
    a_n, d_n, r_n = int(SR * a), int(SR * d), int(SR * r)
    s_n = max(0, n - a_n - d_n - r_n)
    e = np.concatenate([
        np.linspace(0, 1, max(1, a_n)),
        np.linspace(1, s, max(1, d_n)),
        np.full(s_n, s),
        np.linspace(s, 0, max(1, r_n)),
    ])
    if len(e) < n:
        e = np.pad(e, (0, n - len(e)))
    return e[:n]


def tone(freq, dur, harmonics=(1.0, 0.35, 0.15), detune=0.003):
    n = int(SR * dur)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for h, amp in enumerate(harmonics, start=1):
        out += amp * np.sin(2 * np.pi * freq * h * t)
        out += amp * 0.5 * np.sin(2 * np.pi * freq * h * (1 + detune) * t)
    return out / sum(harmonics) / 1.5


def render_sequence(events, total_sec):
    """events: [(start_sec, dur_sec, freq, amp, kind)] -> stereo buffer"""
    n = int(SR * total_sec)
    L = np.zeros(n)
    R = np.zeros(n)
    for start, dur, freq, amp, kind in events:
        s = int(SR * start)
        n_note = min(int(SR * dur), n - s)
        if n_note <= 0:
            continue
        if kind == "pad":
            sig = tone(freq, dur, harmonics=(1.0, 0.3, 0.12, 0.05), detune=0.004)
            sig = sig[:n_note]
            e = np.minimum(1.0, np.linspace(0, 1, len(sig)) * 8) * np.minimum(1.0, np.linspace(1, 0, len(sig)) * 8)
            sig = sig * e
        elif kind == "pluck":
            sig = tone(freq, dur, harmonics=(1.0, 0.5, 0.25, 0.1), detune=0.002)[:n_note]
            sig *= np.exp(-3.5 * np.arange(len(sig)) / len(sig))
            e = env_adsr(len(sig), 0.005, 0.05, 0.6, 0.05)
            sig *= e
        elif kind == "bass":
            sig = tone(freq, dur, harmonics=(1.0, 0.2, 0.05), detune=0.001)[:n_note]
            sig *= env_adsr(len(sig), 0.01, 0.08, 0.75, 0.08)
        else:
            sig = tone(freq, dur)[:n_note]
        n_note = len(sig)
        sig = sig * amp
        pan = 0.5 + 0.25 * np.sin(2 * np.pi * 0.07 * (start + np.arange(n_note) / SR))
        L[s:s + n_note] += sig * (1 - pan * 0.4)
        R[s:s + n_note] += sig * (pan * 0.4 + 0.6)
    return np.stack([L, R], axis=1)


def save_wav(path, stereo):
    peak = np.max(np.abs(stereo)) or 1.0
    stereo = stereo / peak * 0.72
    pcm = (stereo * 32767).astype(np.int16)
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def make_calm(total=16.0):
    chords = [
        ([57, 60, 64, 69], 4.0),  # Am
        ([53, 57, 60, 65], 4.0),  # F
        ([48, 55, 60, 64], 4.0),  # C
        ([55, 59, 62, 67], 4.0),  # G
    ]
    ev = []
    t = 0.0
    for notes, dur in chords:
        for m in notes:
            ev.append((t, dur + 0.4, note_hz(m), 0.16, "pad"))
        t += dur
    # 잔잔한 벨 멜로디
    melody = [(0.5, 76), (1.5, 72), (2.5, 69), (4.5, 72), (5.5, 69), (6.5, 65),
              (8.5, 67), (9.5, 72), (10.5, 76), (12.5, 74), (13.5, 71), (14.5, 67)]
    for st, m in melody:
        ev.append((st, 1.4, note_hz(m), 0.16, "pluck"))
    return render_sequence(ev, total)


def make_bright(total=16.0):
    bpm = 120
    beat = 60.0 / bpm
    progression = [
        [60, 64, 67, 72],  # C
        [55, 59, 62, 67],  # G
        [57, 60, 64, 69],  # Am
        [53, 57, 60, 65],  # F
    ]
    ev = []
    step = beat / 2
    idx = 0
    t = 0.0
    while t < total - 0.01:
        chord = progression[int(t / beat) // 4 % len(progression)]
        m = chord[idx % len(chord)] + (12 if idx % 4 == 2 else 0)
        ev.append((t, 0.34, note_hz(m), 0.2, "pluck"))
        if idx % 4 == 0:
            ev.append((t, 0.5, note_hz(chord[0] - 12), 0.24, "bass"))
        idx += 1
        t += step
    return render_sequence(ev, total)


def make_cinematic(total=16.0):
    ev = []
    # 저음 드론 + 4초마다 상승 코드
    roots = [36, 36, 41, 43]
    for i, r in enumerate(roots):
        ev.append((i * 4.0, 4.2, note_hz(r), 0.28, "bass"))
        ev.append((i * 4.0, 4.2, note_hz(r + 7), 0.12, "pad"))
        ev.append((i * 4.0, 4.2, note_hz(r + 12), 0.1, "pad"))
    # 리듬 펄스
    t = 0.0
    while t < total - 0.01:
        ev.append((t, 0.22, note_hz(60 if int(t / 4) % 2 == 0 else 63), 0.12, "pluck"))
        t += 0.5
    # 브라스 느낌의 코드 히트
    for i, r in enumerate(roots):
        for m in (r + 12, r + 19, r + 24):
            ev.append((i * 4.0, 1.6, note_hz(m), 0.12, "pad"))
    return render_sequence(ev, total)


def main(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    tracks = {"bgm-calm.wav": make_calm(), "bgm-bright.wav": make_bright(), "bgm-cinematic.wav": make_cinematic()}
    for name, data in tracks.items():
        save_wav(os.path.join(out_dir, name), data)
        print("wrote", name)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "assets/bgm-src")
