import React, { useState, useEffect, useRef } from 'react';
import { Radio, Square, AlertTriangle } from 'lucide-react';
import { DMRecordingWave, DMLogo } from '../brand/DMLogo.jsx';
import { Button } from '../ui/Button.jsx';
import { LevelMeter } from '../host/LevelMeter.jsx';
import { formatDuration } from '../../lib/time.js';
import { useTransport } from '../../context/TransportContext.jsx';

export function OnAirScreen({
  session,
  onStopSpeaking,
  capSeconds = 120,
  previewMode = false,
  overrideSpeakingSeconds,
  overrideLevel = 0.65
}) {
  const { transport } = useTransport();
  const [level, setLevel] = useState(overrideLevel);
  const [speakingSeconds, setSpeakingSeconds] = useState(overrideSpeakingSeconds || 0);
  const wakeLockRef = useRef(null);

  useEffect(() => {
    if (previewMode) return undefined;

    const unsubscribe = transport.on('localMicLevel', setLevel);
    setLevel(transport.audioMeter?.currentLevel ?? 0);
    try { navigator.vibrate?.([120, 60, 120]); } catch {}
    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen').then(lock => { wakeLockRef.current = lock; }).catch(() => {});
    }

    const startTime = Date.now();
    const timerInterval = setInterval(() => {
      setSpeakingSeconds(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    return () => {
      unsubscribe?.();
      clearInterval(timerInterval);
      if (wakeLockRef.current) wakeLockRef.current.release().catch(() => {});
    };
  }, [transport, previewMode]);

  const remainingSeconds = Math.max(0, capSeconds - speakingSeconds);
  const isWarning = remainingSeconds <= 15;

  return (
    <div className="min-h-screen flex flex-col justify-between p-6 max-w-md mx-auto bg-background text-foreground">
      <div className="pt-4 text-center space-y-4">
        <div className="flex items-center justify-between">
          <DMLogo size={24} />
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-600 text-white text-xs font-black uppercase tracking-widest">
            <Radio size={14} />
            <span>On Air</span>
          </div>
        </div>
        <div className="flex items-center justify-center gap-2">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-live/20 border border-live text-live text-xs font-black uppercase tracking-widest shadow-lg shadow-live/25 animate-pulse">
            <Radio size={16} />
            <span>You're Live</span>
          </div>

          {isWarning && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500 text-amber-300 text-xs font-black uppercase tracking-wider animate-bounce">
              <AlertTriangle size={14} />
              <span>{remainingSeconds}s left</span>
            </div>
          )}
        </div>

        <div className="space-y-1">
          <h1 className="text-xl font-bold text-white tracking-tight">
            {session?.name || 'Live Stage'}
          </h1>
          <div className="flex items-center justify-center gap-3 font-mono text-white tabular-nums">
            <span className="text-3xl font-black">{formatDuration(speakingSeconds)}</span>
            <span className="text-xs text-muted">/ {formatDuration(capSeconds)} max</span>
          </div>
        </div>

        <div className="p-8 bg-surface border border-red-800 rounded-3xl flex flex-col items-center space-y-6 my-6">
          <div className="w-32 h-32 rounded-full bg-background border-2 border-red-600 ring-4 ring-red-600/20 flex items-center justify-center text-foreground">
            <DMRecordingWave size={72} recording />
          </div>

          <div className="w-full space-y-2">
            <div className="flex justify-between text-xs text-muted font-mono px-1">
              <span>Mic Live Input</span>
              <span>{Math.round(level * 100)}%</span>
            </div>
            <LevelMeter level={level} isMuted={false} barCount={24} />
          </div>

          <p className="text-xs text-muted text-center max-w-xs">
            Speak clearly into your phone's microphone. The entire venue is listening.
          </p>
        </div>
      </div>

      <div className="space-y-3 pb-safe">
        <Button
          size="huge"
          variant="live"
          onClick={onStopSpeaking}
          className="w-full gap-2 text-base font-black uppercase tracking-wider"
        >
          <Square size={20} className="fill-current" />
          <span>Stop Speaking</span>
        </Button>
      </div>
    </div>
  );
}
