import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupervisorSession } from './useSupervisor';

const minute = 60_000;
const day = 24 * 60 * minute;

export function useSupervisorIdle(
  session: SupervisorSession | null,
  sendActivity: (signal: AbortSignal) => Promise<string | undefined>,
  expire: () => void
) {
  const absolute = Date.parse(session?.expiresAtUtc ?? '') || Infinity;
  const idle = Date.parse(session?.idleExpiresAtUtc ?? '') || Infinity;
  const deadline = Math.min(absolute, idle);
  const kind: 'idle' | 'absolute' = idle < absolute ? 'idle' : 'absolute';
  const [warningDeadline, setWarningDeadline] = useState<number>();
  const [activityStatus, setActivityStatus] = useState({ busy: false, error: '' });
  const lastSent = useRef(-Infinity);
  const scheduled = useRef<number | undefined>(undefined);
  const request = useRef<AbortController | null>(null);

  const stopActivity = useCallback(() => {
    window.clearTimeout(scheduled.current);
    scheduled.current = undefined;
    request.current?.abort();
    request.current = null;
  }, []);

  useEffect(() => {
    lastSent.current = -Infinity;
    setActivityStatus({ busy: false, error: '' });
    return stopActivity;
  }, [session?.cedula, session?.expiresAtUtc, session?.persistent, stopActivity]);

  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    let timeout: number;
    function checkDeadline() {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        expire();
        return;
      }
      if (remaining <= minute) setWarningDeadline(deadline);
      const next = remaining > minute ? remaining - minute : remaining;
      timeout = window.setTimeout(checkDeadline, Math.min(next, day));
    }
    checkDeadline();
    return () => window.clearTimeout(timeout);
  }, [deadline, expire]);

  const flush = useCallback(async (showError: boolean) => {
    if (request.current || document.hidden) return;
    window.clearTimeout(scheduled.current);
    scheduled.current = undefined;
    lastSent.current = Date.now();
    const controller = new AbortController();
    request.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 8_000);
    setActivityStatus({ busy: true, error: '' });
    try {
      const error = await sendActivity(controller.signal);
      if (request.current === controller) {
        setActivityStatus({
          busy: false,
          error: showError ? (error || (controller.signal.aborted ? 'No se pudo continuar la sesión. Vuelve a intentar.' : '')) : ''
        });
      }
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) request.current = null;
    }
  }, [sendActivity]);

  const recordActivity = useCallback(() => {
    if (!session || session.persistent || document.hidden || Date.now() >= deadline) return;
    if (scheduled.current !== undefined) return;
    const delay = lastSent.current + minute - Date.now();
    if (delay <= 0 && !request.current) {
      void flush(false);
    } else {
      const eventTime = Date.now();
      scheduled.current = window.setTimeout(() => {
        scheduled.current = undefined;
        if (Date.now() - eventTime <= minute && Date.now() < deadline) void flush(false);
      }, Math.max(0, delay));
    }
  }, [deadline, flush, session]);

  const warning = session && warningDeadline === deadline ? kind : undefined;
  return {
    recordActivity,
    stopActivity: () => {
      stopActivity();
      setActivityStatus({ busy: false, error: '' });
    },
    warning,
    warningDeadline,
    activityStatus,
    continueSession: () => {
      if (warning === 'idle' && Date.now() < deadline) void flush(true);
    }
  };
}
