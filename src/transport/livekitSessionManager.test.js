import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveKitSessionManager } from './livekitSessionManager.js';

function makeStream() {
  const track = { enabled: false, stop: vi.fn() };
  return {
    track,
    stream: {
      getAudioTracks: () => [track],
      getTracks: () => [track]
    }
  };
}

function makeManager() {
  const manager = new LiveKitSessionManager();
  manager.room = {
    localParticipant: {
      publishTrack: vi.fn().mockResolvedValue({}),
      unpublishTrack: vi.fn().mockResolvedValue({})
    },
    disconnect: vi.fn().mockResolvedValue({})
  };
  return manager;
}

describe('LiveKitSessionManager microphone lifecycle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('publishes the supplied microphone stream without opening another capture', async () => {
    const { stream, track } = makeStream();
    const manager = makeManager();
    const getUserMedia = vi.fn();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    await manager.publishMic(stream);

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(manager.localStream).toBe(stream);
    expect(manager.localTrack).toBe(track);
    expect(track.enabled).toBe(true);
    expect(manager.room.localParticipant.publishTrack).toHaveBeenCalledWith(
      track,
      expect.objectContaining({ name: 'microphone' })
    );
  });

  it('captures one stream when no pre-warmed stream is supplied', async () => {
    const { stream, track } = makeStream();
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const manager = makeManager();

    await manager.publishMic();

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(manager.localStream).toBe(stream);
    expect(manager.localTrack).toBe(track);
  });

  it('unpublishes the track and stops only streams it captured itself', async () => {
    const { stream, track } = makeStream();
    const manager = makeManager();
    manager.localStream = stream;
    manager.localTrack = track;
    manager.ownsLocalStream = false;

    const room = manager.room;
    await manager.disconnect();

    expect(room.localParticipant.unpublishTrack).toHaveBeenCalledWith(track, false);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
    expect(manager.room).toBeNull();
    expect(manager.localTrack).toBeNull();
    expect(track.enabled).toBe(false);
    expect(track.stop).not.toHaveBeenCalled();
  });

  it('stops a stream captured by the session manager on disconnect', async () => {
    const { stream, track } = makeStream();
    const manager = makeManager();
    manager.localStream = stream;
    manager.localTrack = track;
    manager.ownsLocalStream = true;

    await manager.disconnect();

    expect(track.stop).toHaveBeenCalledTimes(1);
  });
});
