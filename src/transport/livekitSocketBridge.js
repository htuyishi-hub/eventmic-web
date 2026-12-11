/**
 * Binds SocketClient events to LiveKitTransport handlers.
 */

export function attachSocketListeners(transport, socketClient, sessionManager) {
  socketClient.on('connection', (st) => transport.setConnectionState(st));

  socketClient.on('init', (d) => {
    if (d.session) transport.emit('session', d.session);
    if (d.queue) transport.emit('queue', d.queue);
    if (d.floor !== undefined) transport.emit('floor', d.floor);
    if (d.attendeeCount !== undefined) transport.emit('attendees', { count: d.attendeeCount });
    if (d.metrics) transport.emit('metrics', d.metrics);
    if (Array.isArray(d.messages)) transport.emit('messages', d.messages);
  });

  socketClient.on('queue_update', (d) => {
    transport.emit('queue', d.queue);
    if (d.attendeeCount !== undefined) transport.emit('attendees', { count: d.attendeeCount });
    if (d.fairModeActive !== undefined) transport.emit('fairMode', d.fairModeActive);
  });

  socketClient.on('queue_position', (d) => {
    transport.emit('queue_position', d.position);
    if (d.attendeeCount !== undefined) transport.emit('attendees', { count: d.attendeeCount });
  });

  socketClient.on('floor_update', (d) => transport.emit('floor', d.floor));
  socketClient.on('preempted', (d) => transport.emit('preempted', d.message));
  socketClient.on('duck_stage', (d) => transport.emit('duck_stage', d));
  socketClient.on('turn_warning', (d) => transport.emit('turn_warning', d.secondsLeft));
  socketClient.on('metrics_update', (d) => transport.emit('metrics', d.metrics));
  socketClient.on('avatar_updated', (d) => transport.emit('avatar', d));
  socketClient.on('avatar_deleted', (d) => transport.emit('avatar', d));
  socketClient.on('settings_update', (d) => transport.emit('settings', d.settings));
  socketClient.on('messages', (d) => transport.emit('messages', d.messages || []));

  socketClient.on('turn_granted', async (d) => {
    const startMs = Date.now();
    transport.setSelfState('preparing');
    try {
      await sessionManager.connectRoom(d.livekitUrl, d.token, transport.role);
      await sessionManager.publishMic(transport.preWarmedStream);

      // Meter the exact stream being published; never open a second microphone for UI levels.
      transport.audioMeter.start(sessionManager.localStream, (level) => {
        transport.emit('localMicLevel', level);
      });

      socketClient.send('record_latency', { grantToAudioMs: Date.now() - startMs, role: transport.role });
      transport.setSelfState('on_air');
      transport.emit('turn_granted', { ...d, grantToAudioMs: Date.now() - startMs });
    } catch (err) {
      transport.audioMeter.stop();
      transport.emit('localMicLevel', 0);
      await sessionManager.disconnect();
      socketClient.send('livekit_failed', {});
      transport.setSelfState('listening');
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      transport.emit('error', {
        code: denied ? 'MIC_DENIED' : 'LIVEKIT_CONNECT_FAILED',
        message: denied ? 'Microphone permission is required to speak' : 'Could not start your microphone. Please try again.'
      });
    }
  });

  socketClient.on('turn_ended', async () => {
    transport.audioMeter.stop();
    transport.emit('localMicLevel', 0);
    await sessionManager.disconnect();
    transport.setSelfState('listening');
  });
}
