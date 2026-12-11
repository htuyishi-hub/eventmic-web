import wasmUrl from '@ai-ecoverse/wasm-webrtc-audio-processing/webrtc-audio-processing.wasm?url';

const PROCESSOR_NAME = 'eventmic-pa-aec3';

export class PaReferenceAec {
  static async create(context, options = {}) {
    if (!context?.audioWorklet || typeof AudioWorkletNode === 'undefined') {
      throw new Error('This browser does not support AudioWorklet');
    }
    if (context.sampleRate !== 48000) {
      throw new Error(`PA-reference AEC3 currently requires a 48 kHz host audio context (found ${context.sampleRate} Hz)`);
    }

    await context.audioWorklet.addModule(new URL('./paReferenceAecWorklet.js', import.meta.url));
    const response = await fetch(wasmUrl);
    if (!response.ok) throw new Error(`Unable to load AEC3 WebAssembly (${response.status})`);
    const wasmModule = await WebAssembly.compile(await response.arrayBuffer());

    return new PaReferenceAec(context, wasmModule, options);
  }

  constructor(context, wasmModule, options = {}) {
    this.context = context;
    this.wasmModule = wasmModule;
    this.onStats = options.onStats || (() => {});
    this.onError = options.onError || (() => {});
    this.connections = new Set();
    this.disposed = false;
  }

  attach(sourceNode, referenceNode, destination, role = 'speaker') {
    if (this.disposed) throw new Error('AEC3 engine has been disposed');
    if (!sourceNode || !referenceNode || !destination) {
      throw new Error('AEC3 needs a microphone source, PA reference node, and destination');
    }

    const node = new AudioWorkletNode(this.context, PROCESSOR_NAME, {
      numberOfInputs: 2,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
      processorOptions: { wasmModule: this.wasmModule }
    });

    // Keep the feedback cycle explicit and bounded in the Web Audio graph.
    const cycleDelay = this.context.createDelay(0.1);
    cycleDelay.delayTime.setValueAtTime(128 / this.context.sampleRate, this.context.currentTime);

    sourceNode.connect(node, 0, 0);
    referenceNode.connect(node, 0, 1);
    node.connect(cycleDelay);
    cycleDelay.connect(destination);

    node.port.onmessage = (event) => {
      if (event.data?.type === 'stats') this.onStats({ role, ...event.data.stats });
      if (event.data?.type === 'error') this.onError({ role, message: event.data.message });
    };

    const connection = {
      node,
      cycleDelay,
      dispose: () => {
        try { sourceNode.disconnect(node); } catch {}
        try { referenceNode.disconnect(node); } catch {}
        try { node.disconnect(); } catch {}
        try { cycleDelay.disconnect(); } catch {}
        try { node.port.postMessage({ type: 'dispose' }); } catch {}
        try { node.port.close(); } catch {}
        this.connections.delete(connection);
      }
    };
    this.connections.add(connection);
    return connection;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const connection of Array.from(this.connections)) connection.dispose();
    this.connections.clear();
    this.wasmModule = null;
  }
}
