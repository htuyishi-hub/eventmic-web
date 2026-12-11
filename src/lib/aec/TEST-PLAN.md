# PA-reference AEC3 manual test plan

Do not use this prototype at a live event until these checks pass.

## Preconditions
- Use the admin/host computer as the PA mixer.
- Connect the PA amplifier with a wired output for the baseline.
- Confirm the host AudioContext is 48 kHz.
- Remove/disable configured multi-output routes; this prototype intentionally supports one primary output only.
- Start at a conservative PA volume and keep the host master mute available.

## Test sequence
1. Run the existing session with AEC3 Off. Record a short baseline of echo and mouth-to-PA delay.
2. Open Host Settings → Audio DSP & Processing and switch PA-reference Echo Cancellation (AEC3) to Active.
3. Confirm the UI reports Active and the stats begin populating after the filter adapts.
4. Have one speaker talk normally while their phone is near the PA, then farther away. Listen for echo reduction, voice distortion, dropouts, or pumping.
5. Repeat with a second speaker after the first turn ends. Confirm each source remains independently processed.
6. Switch AEC3 Off and repeat the same speech at the same PA volume for an A/B comparison.
7. Only after the wired baseline is stable, test a different room and then Bluetooth output separately.

## Stop conditions
Immediately switch AEC3 Off or mute the PA if there is squealing, rapidly increasing feedback, severe voice distortion, or repeated audio dropouts. Do not increase PA gain to compensate for a weak or unstable signal.

## Measurements
Record host sample rate, output route, PA level, phone distance, AEC delay estimate, ERLE, and perceived mouth-to-PA latency. AEC's delay estimate is not the same as end-to-end speech latency.
