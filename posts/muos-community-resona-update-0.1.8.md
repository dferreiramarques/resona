# Resona for muOS 0.1.8: fixed chords, a tempo in BPM, input gain

A quick update on Resona, the ambient instrument with the synth on the handheld and the lights on
the TV. Thanks to everyone who tried it! 0.1.8 adds more control over the harmony and the timing,
mostly for playing without a microphone.

![The new SETTINGS rows](resona-0.1.8-settings.png)

## What's new

**Chords: wander or fixed.** SETTINGS > "chords".
- "wander" is how it always worked: the chord moves on its own every few seconds, pulled towards
  what the mic hears.
- "fixed" holds the chord on the root you pick. The pads play the degrees ticked in "degrees":
  only I gives one note that never changes, and I + III + V gives the triad. The arpeggio plays
  the same degrees. It only changes when you change the root, the scale or the degrees.

**Tempo.** SETTINGS > "tempo": "free" (as before) or 40 to 240 BPM.
- With a tempo, engines A and B pulse on a shared grid of sixteenth notes, so they stay in sync.
  How many sixteenths each one waits still comes from the map: move A or B further from the
  "life" node and it plays slower.
- The echo's time follows the tempo.
- "chord every" sets how often the chord changes in "wander": every 1, 2, 4, 8 or 16 bars, always
  on the bar line.

**Input gain.** SETTINGS > "input gain", -12 to +30 dB, applied to the mic before everything
else. It's handy for quiet USB mics, since the mic also drives the vocoder, the grains and the
chord choices. It's saved in `resona.cfg` as `input_gain`.

**Also:**
- the SETTINGS page now scrolls;
- the map's title shows "fixed" and the BPM when they're on;
- the package's screenshot and the PC stage window are now in English (0.1.7).

## Updating

From inside Resona: Start > check for updates, then start Resona again. Your sound and
settings are kept. Or download `Resona-handheld-0.1.8-portmaster-aarch64.zip` from the
[resona-muOS release](https://github.com/dferreiramarques/kerf/releases/tag/resona-muOS) and copy
it over the old one.

0.1.8 has only been tested on a PC so far, so if something sounds off on your device,
`ports/resona/resona-log.txt` helps. Feedback welcome!
