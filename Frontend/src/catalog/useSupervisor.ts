import { useCallback, useEffect, useRef, useState } from 'react';

const base = '/api/supervisor';

export type SupervisorSession = {
  cedula: string;
  persistent: boolean;
  expiresAtUtc?: string | null;
  idleTimeoutMinutes?: number | null;
};

type SessionPayload = {
  cedula?: string | null;
  persistent?: boolean;
  expiresAtUtc?: string | null;
  idleTimeoutMinutes?: number | null;
  csrfToken?: string;
};

export function useSupervisor({ onPassiveExpiration }: { onPassiveExpiration?: () => void } = {}) {
  const [session, setSession] = useState<SupervisorSession | null>(null);
  const [checked, setChecked] = useState(false);
  const [available, setAvailable] = useState(true);
  const [lastCedula, setLastCedula] = useState('');
  const csrf = useRef('');
  const sessionRead = useRef(0);
  const sessionRef = useRef<SupervisorSession | null>(null);
  const onPassiveExpirationRef = useRef(onPassiveExpiration);
  onPassiveExpirationRef.current = onPassiveExpiration;

  const updateSession = useCallback((next: SupervisorSession | null) => {
    sessionRef.current = next;
    setSession(next);
    if (next?.cedula) setLastCedula(next.cedula);
  }, []);

  const loadSession = useCallback(async (signal?: AbortSignal): Promise<SupervisorSession | null> => {
    const read = ++sessionRead.current;
    const isCurrent = () => read === sessionRead.current && !signal?.aborted;
    try {
      const response = await fetch(`${base}/session`, {
        signal,
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      if (!isCurrent()) return null;
      if (!response.ok) {
        if (response.status === 403 || response.status === 503) setAvailable(false);
        if (!signal?.aborted) setChecked(true);
        return null;
      }
      const data: SessionPayload = await response.json();
      if (!isCurrent()) return null;
      setAvailable(true);
      csrf.current = data.csrfToken || '';
      const next: SupervisorSession | null = data.cedula
        ? {
            cedula: data.cedula,
            persistent: Boolean(data.persistent),
            expiresAtUtc: data.expiresAtUtc ?? null,
            idleTimeoutMinutes: data.idleTimeoutMinutes ?? null
          }
        : null;
      const hadSession = sessionRef.current !== null;
      updateSession(next);
      setChecked(true);
      if (hadSession && !next) onPassiveExpirationRef.current?.();
      return next;
    } catch {
      if (!signal?.aborted) setChecked(true);
      return null;
    }
  }, [updateSession]);

  useEffect(() => {
    const controller = new AbortController();
    void loadSession(controller.signal);
    return () => controller.abort();
  }, [loadSession]);

  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden && sessionRef.current) {
        void loadSession();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadSession]);

  const request = useCallback(async (path: string, options: RequestInit = {}) => {
    const headers = new Headers(options.headers);
    headers.set('Accept', 'application/json');
    if (options.body) headers.set('Content-Type', 'application/json');
    if (csrf.current) headers.set('X-CSRF-TOKEN', csrf.current);
    const response = await fetch(base + path, {
      ...options,
      headers,
      credentials: 'same-origin',
      cache: 'no-store'
    });
    const expired = !options.signal?.aborted && (response.status === 401 || response.status === 403) && !['/session', '/login'].includes(path);
    return { response, expired };
  }, []);

  const login = useCallback(async (cedula: string, password: string, rememberDevice: boolean): Promise<{ ok: boolean; error?: string; session?: SupervisorSession | null }> => {
    try {
      if (!csrf.current) await loadSession();
      const { response } = await request('/login', {
        method: 'POST',
        body: JSON.stringify({ cedula: cedula.trim(), password, rememberDevice })
      });
      if (response.status === 429) {
        return { ok: false, error: 'Demasiados intentos. Espera un minuto y vuelve a intentar.' };
      }
      if (response.status === 503) {
        return { ok: false, error: 'El servicio de supervisión no está disponible en este momento.' };
      }
      if (response.status === 403) {
        return { ok: false, error: 'El acceso de supervisores requiere HTTPS.' };
      }
      if (!response.ok) {
        return { ok: false, error: 'No se pudo iniciar sesión. Verifica la cédula y la contraseña.' };
      }
      const next = await loadSession();
      if (!next) {
        return { ok: false, error: 'No se pudo confirmar la sesión. Intenta nuevamente.' };
      }
      return { ok: true, session: next };
    } catch {
      return { ok: false, error: 'No se pudo conectar con el servidor. Verifica la red interna.' };
    }
  }, [loadSession, request]);

  const logout = useCallback(async (): Promise<boolean> => {
    try {
      const { response } = await request('/logout', { method: 'POST' });
      if (response.status === 401 || response.ok) {
        sessionRead.current++;
        csrf.current = '';
        updateSession(null);
        await loadSession();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [loadSession, request, updateSession]);

  const markExpired = useCallback(() => {
    sessionRead.current++;
    csrf.current = '';
    updateSession(null);
  }, [updateSession]);

  return {
    session,
    checked,
    available,
    lastCedula,
    loadSession,
    request,
    login,
    logout,
    markExpired
  };
}
