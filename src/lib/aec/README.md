# PA-reference AEC3 prototype

This is an opt-in host-side echo-cancellation prototype for the primary 48 kHz PA output.

- Each remote speaker microphone receives an independent WebRTC AEC3 instance.
- The far-end reference is tapped from the host's post-volume/post-mute mono mix (g.muteGain).
- The AEC output is inserted before that speaker's existing high-pass, limiter, mute, and ducking chain.
- A short explicit delay breaks the Web Audio feedback cycle. Expect about 19 ms of AEC algorithmic latency plus the graph delay.
- Multi-output routing is deliberately rejected for this prototype because each physical output currently has its own AudioContext, gain, and delay. A single shared reference would not accurately describe all PA outputs.
- The host AudioContext must run at 48 kHz. Unsupported rates fail with a clear error; there is no silent resampling fallback.

Enable from the host audio engine after the audio context is running:

    await hostAudio.enablePaReferenceAec();

Disable and restore the direct mic path:

    hostAudio.disablePaReferenceAec();

This is experimental and must be tested with a wired PA before being used in a live event. AEC does not guarantee removal of feedback caused by clipping, room reverberation, bad routing, or excessive PA gain.
