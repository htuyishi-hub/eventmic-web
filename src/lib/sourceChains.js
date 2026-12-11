/**
 * Manages per-source audio chains for principal, attendee, and urgent blip.
 */
import { computeRmsLevel } from './audioGraph.js';

export class SourceChainManager {
  constructor(ctx, volumeGain, options = {}) {
    this.ctx = ctx;
    this.volumeGain = volumeGain;
    this.sources = new Map();
    this.mutes = { principal: false, attendee: false, urgent: false };
    this.isDucked = false;
    this.referenceNode = options.referenceNode || null;
    this.paReferenceAec = null;
    this.onAecStats = options.onAecStats || (() => {});
    this.onAecError = options.onAecError || (() => {});
    this.highPassConfig = options.highPass || { enabled: true, hz: 80 };
    this.gateConfig = options.gate || { enabled: false, thresholdDb: -45, releaseMs: 150 };
    this.limiterEnabled = options.limiterEnabled !== false;

    // Duck gain controls ducking of stage & attendee when urgent blip speaks
    this.duckGain = ctx.createGain();
    this.duckGain.gain.setValueAtTime(1.0, ctx.currentTime);
    this.duckGain.connect(volumeGain);

    // Urgent bypasses duck gain directly to volume gain
    this.urgentGain = ctx.createGain();
    this.urgentGain.gain.setValueAtTime(1.0, ctx.currentTime);
    this.urgentGain.connect(volumeGain);
  }

  createChain(role) {
    const ctx = this.ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;

    const muteGain = ctx.createGain();
    muteGain.gain.setValueAtTime(this.mutes[role] ? 0 : 1.0, ctx.currentTime);

    if (role === 'principal') {
      // Principal chain: HighPass -> Gate -> Limiter -> muteGain -> duckGain
      const hp = ctx.createBiquadFilter();
      const gateNode = this.gateConfig.enabled ? this.createGateNode() : null;
      hp.type = this.highPassConfig.enabled ? 'highpass' : 'allpass';
      hp.frequency.setValueAtTime(this.highPassConfig.hz || 80, ctx.currentTime);
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.setValueAtTime(this.limiterEnabled ? -3 : 0, ctx.currentTime);
      limiter.ratio.setValueAtTime(this.limiterEnabled ? 20 : 1, ctx.currentTime);
      if (gateNode) { hp.connect(gateNode); gateNode.connect(limiter); }
      else hp.connect(limiter);
      limiter.connect(muteGain);
      muteGain.connect(this.duckGain);
      return { inputNode: hp, analyser, muteGain, hp, gateNode, limiter };
    }

    if (role === 'urgent') {
      // Urgent blip: Own gain -> muteGain -> urgentGain (bypasses ducking)
      const ownGain = ctx.createGain();
      ownGain.gain.setValueAtTime(1.0, ctx.currentTime);
      ownGain.connect(muteGain);
      muteGain.connect(this.urgentGain);
      return { inputNode: ownGain, analyser, muteGain, ownGain };
    }

    // Default Attendee: HighPass -> Gate -> Limiter -> muteGain -> duckGain
    const hp = ctx.createBiquadFilter();
    const gateNode = this.gateConfig.enabled ? this.createGateNode() : null;
    hp.type = this.highPassConfig.enabled ? 'highpass' : 'allpass';
    hp.frequency.setValueAtTime(this.highPassConfig.hz || 80, ctx.currentTime);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(this.limiterEnabled ? -3 : 0, ctx.currentTime);
    limiter.ratio.setValueAtTime(this.limiterEnabled ? 20 : 1, ctx.currentTime);
    if (gateNode) { hp.connect(gateNode); gateNode.connect(limiter); }
    else hp.connect(limiter);
    limiter.connect(muteGain);
    muteGain.connect(this.duckGain);
    return { inputNode: hp, analyser, muteGain, hp, gateNode, limiter };
  }

  createGateNode() {
    const gate = this.ctx.createScriptProcessor(512, 1, 1);
    let currentGain = 1;
    gate.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const output = event.outputBuffer.getChannelData(0);
      if (!this.gateConfig.enabled) {
        output.set(input);
        return;
      }
      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      const db = 20 * Math.log10(Math.max(Math.sqrt(sum / input.length), 1e-5));
      const target = db >= (this.gateConfig.thresholdDb ?? -45) ? 1 : 0;
      const rate = target > currentGain ? 0.05 : 0.005;
      for (let i = 0; i < input.length; i++) {
        currentGain += (target - currentGain) * rate;
        output[i] = input[i] * currentGain;
      }
    };
    return gate;
  }

  setHighPass(config) {
    this.highPassConfig = { enabled: Boolean(config.enabled), hz: Number(config.hz) || 80 };
    for (const source of this.sources.values()) {
      if (source.chain?.hp) {
        source.chain.hp.type = this.highPassConfig.enabled ? 'highpass' : 'allpass';
        source.chain.hp.frequency.setValueAtTime(this.highPassConfig.hz, this.ctx.currentTime);
      }
    }
  }

  setGate(config) {
    const wasEnabled = this.gateConfig.enabled;
    this.gateConfig = { ...this.gateConfig, ...config };
    if (wasEnabled !== this.gateConfig.enabled) {
      for (const [role, source] of Array.from(this.sources.entries())) {
        const stream = source.stream;
        try { source.sourceNode.disconnect(); } catch {}
        source.aecConnection?.dispose();
        const nodes = new Set(Object.values(source.chain || {}));
        for (const node of nodes) { try { node?.disconnect?.(); } catch {} }
        this.sources.delete(role);
        this.attach(role, stream);
      }
    }
  }

  setLimiter(enabled) {
    this.limiterEnabled = Boolean(enabled);
    for (const source of this.sources.values()) {
      if (source.chain?.limiter) {
        source.chain.limiter.threshold.setValueAtTime(this.limiterEnabled ? -3 : 0, this.ctx.currentTime);
        source.chain.limiter.ratio.setValueAtTime(this.limiterEnabled ? 20 : 1, this.ctx.currentTime);
      }
    }
  }

  setPaReferenceAec(engine) {
    this.paReferenceAec = engine || null;
    for (const [role, source] of Array.from(this.sources.entries())) {
      this.attach(role, source.stream);
    }
  }

  attach(role, stream) {
    const existing = this.sources.get(role);
    if (existing?.sourceNode) {
      try { existing.sourceNode.disconnect(); } catch {}
      existing.aecConnection?.dispose();
    }

    if (!stream) {
      this.sources.delete(role);
      return;
    }

    let chain = existing?.chain;
    if (!chain) {
      chain = this.createChain(role);
    }

    const sourceNode = this.ctx.createMediaStreamSource(stream);
    sourceNode.connect(chain.analyser);
    let aecConnection = null;
    if (this.paReferenceAec && this.referenceNode && role !== 'urgent') {
      try {
        aecConnection = this.paReferenceAec.attach(sourceNode, this.referenceNode, chain.inputNode, role);
      } catch (error) {
        this.onAecError({ role, message: error?.message || 'AEC3 could not attach; using direct microphone path' });
        sourceNode.connect(chain.inputNode);
      }
    } else {
      sourceNode.connect(chain.inputNode);
    }

    this.sources.set(role, { stream, sourceNode, chain, aecConnection });
  }

  duckStage(duck, factor = 0.3) {
    this.isDucked = Boolean(duck);
    const now = this.ctx.currentTime;
    const target = this.isDucked ? Math.max(0.1, Math.min(1.0, factor)) : 1.0;
    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setValueAtTime(this.duckGain.gain.value, now);
    this.duckGain.gain.linearRampToValueAtTime(target, now + 0.05);
  }

  muteSource(role, muted) {
    this.mutes[role] = Boolean(muted);
    const s = this.sources.get(role);
    if (s?.chain?.muteGain) {
      const now = this.ctx.currentTime;
      s.chain.muteGain.gain.cancelScheduledValues(now);
      s.chain.muteGain.gain.setValueAtTime(s.chain.muteGain.gain.value, now);
      s.chain.muteGain.gain.linearRampToValueAtTime(this.mutes[role] ? 0 : 1.0, now + 0.01);
    }
  }

  getLevels() {
    const res = {};
    for (const role of ['principal', 'attendee', 'urgent']) {
      const s = this.sources.get(role);
      const lvl = s?.stream && !this.mutes[role] ? computeRmsLevel(s.chain.analyser) : 0;
      res[role] = {
        in: Number(lvl.toFixed(3)),
        muted: Boolean(this.mutes[role]),
        active: Boolean(s?.stream)
      };
    }
    return res;
  }

  dispose() {
    for (const [role, s] of this.sources.entries()) {
      try { s.sourceNode.disconnect(); } catch {}
      s.aecConnection?.dispose();
    }
    this.sources.clear();
  }
}
