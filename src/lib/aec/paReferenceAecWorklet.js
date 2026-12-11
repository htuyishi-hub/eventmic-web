import { instantiate } from '@ai-ecoverse/wasm-webrtc-audio-processing';

class EventMicPaAecProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const wasmModule = options.processorOptions?.wasmModule;
    if (!wasmModule) throw new Error('AEC3 WebAssembly module was not provided');
    this.canceller = instantiate(wasmModule).create({
      sampleRate: 48000,
      noiseSuppression: false
    });
    this.lastStatsFrame = 0;
    this.port.onmessage = (event) => {
      if (event.data?.type === 'dispose') {
        this.canceller?.destroy();
        this.canceller = null;
      }
    };
  }

  process(inputs, outputs) {
    const output = outputs[0]?.[0];
    if (!output) return true;
    const mic = inputs[0]?.[0];
    const reference = inputs[1]?.[0];

    if (!this.canceller) {
      output.fill(0);
      return true;
    }
    if (!mic || !reference) {
      output.set(mic || new Float32Array(output.length));
      return true;
    }

    try {
      this.canceller.cancel(mic, reference, output);
      if (currentFrame - this.lastStatsFrame >= sampleRate / 2) {
        this.lastStatsFrame = currentFrame;
        this.port.postMessage({ type: 'stats', stats: this.canceller.stats() });
      }
    } catch (error) {
      output.set(mic);
      this.port.postMessage({ type: 'error', message: error?.message || 'AEC3 processing failed' });
    }
    return true;
  }
}

registerProcessor('eventmic-pa-aec3', EventMicPaAecProcessor);
