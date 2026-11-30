# Rhythm and step patterns

Struck instruments on **color, motion, light and signal** layers have a **Rhythm** setting.

## On the beat
The layer gets a chance to play on every beat (quarter note). **Play every** 1, 2, 4 or 8 beats thins it out. Light layers play at most every 4 beats.

## Step pattern
A row of steps, each a **16th note**. Lit steps are where the layer *may* play; the picture decides whether it does:
- color: only while the color covers 3% of the frame or more
- motion: only while the picture is moving (over 6%)
- signal (chord / wave shape): whenever the signal has peaks
- light: always, louder in brighter light

Loudness and pitch still come from the picture, so the same pattern breathes with the scene. **Chance it plays** (More) randomly drops lit steps.

**Steps (16ths):** 3, 4, 5, 6, 7, 8, 12 or 16.
- 4 steps = one beat, 8 = half a bar, 16 = one bar of 4/4.
- 12 steps = a bar of triplet-feel 12/16 against the beat.
- **Odd lengths make polyrhythms.** Every pattern loops on its own length from the same clock, so a 5-step rim against an 8-step kick and a 7-step metal line realign only every 280 sixteenths. The *Polyrhythm glass* example does this.

Darker outlined steps mark each beat (every 4th step). The underline shows the step playing now.

Changing the step count keeps the steps you set and pads with empty ones.

## Building a kit
Add one **Motion** layer per drum: Kick, Snare, Closed hi-hat. Each starts with a classic pattern. Edit, then save the whole thing as a mix. The *Highway drum machine* example is a full kit with a 16-step kick, 8-step snare and 6-step hats over a bass that follows the traffic.

## Locking traffic to the beat
Vehicles and tripwires are events, not levels, so they don't use patterns. Instead, **More → Lock to the beat** delays each note to the next 16th so traffic stays in time with the drums.
