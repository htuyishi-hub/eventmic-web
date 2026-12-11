import { Room, RoomEvent, AudioPresets, Track } from 'livekit-client';

/**
 * Manages the single local microphone stream used by LiveKit for a speaking turn.
 * The stream is captured once, published once, and can also feed the local level meter.
 */
export class LiveKitSessionManager {
  constructor(options = {}) {
    this.room = null;
    this.localTrack = null;
    this.localStream = null;
    this.ownsLocalStream = false;
    this.grantTimestamp = 0;
    this.onTrackSubscribed = options.onTrackSubscribed || (() => {});
    this.onTrackUnsubscribed = options.onTrackUnsubscribed || (() => {});
    this.onAudioPlaybackChanged = options.onAudioPlaybackChanged || (() => {});
  }

  createRoom() {
    return new Room({
      adaptiveStream: false,
      dynacast: false,
      stopLocalTrackOnUnpublish: false,
      audioCaptureDefaults: {
        autoGainControl: true,
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1
      },
      publishDefaults: {
        audioPreset: AudioPresets.speech,
        audioBitrate: 40000,
        dtx: true,
        red: false
      }
    });
  }

  async connectRoom(url, token, role) {
    if (this.room) await this.disconnect();
    this.room = this.createRoom();

    if (role === 'admin') {
      this.room.on(RoomEvent.TrackSubscribed, (track, pub, participant) => {
        if (track.kind === Track.Kind.Audio || track.kind === 'audio') {
          if (track.mediaStreamTrack) {
            const stream = new MediaStream([track.mediaStreamTrack]);
            const pRole = participant.identity?.startsWith('prn-') || participant.identity?.startsWith('prin-')
              ? 'principal'
              : 'attendee';
            this.onTrackSubscribed(stream, pRole, participant.identity);
          }
        }
      });

      this.room.on(RoomEvent.TrackUnsubscribed, (track) => {
        if (track.kind === Track.Kind.Audio || track.kind === 'audio') this.onTrackUnsubscribed();
      });
    }

    this.room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      this.onAudioPlaybackChanged(this.room.canPlaybackAudio);
    });

    await this.room.connect(url, token);
    return this.room;
  }

  async publishMic(existingStream) {
    if (!this.room?.localParticipant) throw new Error('LiveKit room is not connected');

    const startMs = Date.now();
    let stream = existingStream || null;
    let ownsStream = false;

    try {
      let track = stream?.getAudioTracks().find((item) => item.readyState !== 'ended');
      if (!track) {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            autoGainControl: true,
            echoCancellation: true,
            noiseSuppression: true,
            channelCount: 1
          }
        });
        ownsStream = true;
        track = stream.getAudioTracks().find((item) => item.readyState !== 'ended');
      }
      if (!track) throw new Error('No microphone audio track is available');

      track.enabled = true;
      await this.room.localParticipant.publishTrack(track, {
        name: 'microphone',
        source: Track.Source.Microphone
      });

      this.localStream = stream;
      this.localTrack = track;
      this.ownsLocalStream = ownsStream;
      return Date.now() - startMs;
    } catch (err) {
      if (ownsStream && stream) stream.getTracks().forEach((item) => item.stop());
      this.localStream = null;
      this.localTrack = null;
      this.ownsLocalStream = false;
      throw err;
    }
  }

  async muteLocalMic(muted) {
    if (this.localTrack) this.localTrack.enabled = !muted;
  }

  async disconnect() {
    const room = this.room;
    const track = this.localTrack;
    const stream = this.localStream;
    const ownsStream = this.ownsLocalStream;

    this.localTrack = null;
    this.localStream = null;
    this.ownsLocalStream = false;

    if (track) {
      track.enabled = false;
      try {
        await room?.localParticipant?.unpublishTrack(track, false);
      } catch {}
    }

    if (ownsStream && stream) stream.getTracks().forEach((item) => item.stop());

    if (room) {
      try { await room.disconnect(); } catch {}
    }
    this.room = null;
  }
}
