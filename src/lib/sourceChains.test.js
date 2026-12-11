import { describe, it, expect, vi } from 'vitest';
import { SourceChainManager } from './sourceChains.js';
import { createMockAudioContext } from './mockAudioContext.js';

describe('SourceChainManager single-path DSP and PA-reference AEC', () => {
  it('uses the role chain as the only audible path when AEC is off', () => {
    const ctx = createMockAudioContext();
    const manager = new SourceChainManager(ctx, ctx.createGain());
    const stream = { id: 'speaker-stream' };

    manager.attach('attendee', stream);

    const source = manager.sources.get('attendee');
    expect(source.sourceNode.connect).toHaveBeenCalledWith(source.chain.analyser);
    expect(source.sourceNode.connect).toHaveBeenCalledWith(source.chain.inputNode);
    expect(source.chain.gateNode).toBeNull();
    manager.dispose();
  });

  it('routes a speaker through the AEC node and restores direct input when disabled', () => {
    const ctx = createMockAudioContext();
    const referenceNode = ctx.createGain();
    const manager = new SourceChainManager(ctx, ctx.createGain(), { referenceNode });
    const stream = { id: 'speaker-stream' };
    const dispose = vi.fn();
    const aec = { attach: vi.fn(() => ({ dispose })) };

    manager.attach('attendee', stream);
    manager.setPaReferenceAec(aec);

    let source = manager.sources.get('attendee');
    expect(aec.attach).toHaveBeenCalledWith(source.sourceNode, referenceNode, source.chain.inputNode, 'attendee');
    expect(source.sourceNode.connect).toHaveBeenCalledTimes(1);
    expect(source.sourceNode.connect).toHaveBeenCalledWith(source.chain.analyser);

    manager.setPaReferenceAec(null);
    source = manager.sources.get('attendee');
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(source.sourceNode.connect).toHaveBeenCalledWith(source.chain.inputNode);
    manager.dispose();
  });

  it('does not add ScriptProcessor latency until the noise gate is enabled', () => {
    const ctx = createMockAudioContext();
    const manager = new SourceChainManager(ctx, ctx.createGain());
    manager.attach('attendee', { id: 'speaker-stream' });
    expect(ctx.createScriptProcessor).not.toHaveBeenCalled();

    manager.setGate({ enabled: true });
    expect(ctx.createScriptProcessor).toHaveBeenCalledTimes(1);
    expect(manager.sources.get('attendee').chain.gateNode).toBeTruthy();

    manager.setGate({ enabled: false });
    expect(manager.sources.get('attendee').chain.gateNode).toBeNull();
    manager.dispose();
  });
});
