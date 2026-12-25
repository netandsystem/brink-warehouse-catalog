import { useEffect, useRef, useState } from 'react';
import type { Product } from './products';

type CatalogPage = { products: Product[]; page: number; hasMore: boolean; imagesAvailable: boolean; locationsAvailable?: boolean };

export function useCatalog() {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [interval, setIntervalSeconds] = useState(120);
  const [result, setResult] = useState<CatalogPage>();
  const [loading, setLoading] = useState(true);
  const [loadingList, setLoadingList] = useState(true);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [error, setError] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [displayQuery, setDisplayQuery] = useState('');
  const refreshCurrent = useRef<() => void>(() => {});

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/catalog-settings', { cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(settings => {
        const seconds = settings?.refreshIntervalSeconds;
        if (Number.isFinite(seconds) && seconds > 0) setIntervalSeconds(seconds);
      }).catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let active = true;
    let request: AbortController | undefined;
    let timer: number;
    let hasLoaded = false;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => document.hidden ? schedule() : load(true), interval * 1000);
    };
    async function load(background: boolean) {
      window.clearTimeout(timer);
      if (request) return;
      const controller = new AbortController();
      request = controller;
      setLoading(true);
      if (!background) setLoadingList(true);
      try {
        const params = new URLSearchParams({ q: query.trim(), page: String(page) });
        const response = await fetch('/api/catalog?' + params, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Catálogo no disponible');
        const data: CatalogPage = await response.json();
        if (!active) return;
        setResult(data);
        hasLoaded = true;
        setDisplayQuery(query.trim());
        setOffline(false);
        setError(false);
        setRefreshError(false);
      } catch {
        if (!active) return;
        setOffline(true);
        if (background) setRefreshError(true);
        else { setResult(undefined); setError(true); }
      } finally {
        if (active) {
          request = undefined;
          setLoading(false);
          setLoadingList(false);
          schedule();
        }
      }
    }

    setLoading(true);
    setLoadingList(true);
    refreshCurrent.current = () => { void load(hasLoaded); };
    timer = window.setTimeout(() => load(false), query ? 250 : 0);
    const onVisible = () => { if (!document.hidden) void load(hasLoaded); };
    const onOffline = () => setOffline(true);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    window.addEventListener('offline', onOffline);
    return () => {
      active = false;
      request?.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      window.removeEventListener('offline', onOffline);
    };
  }, [query, page, interval, revision]);

  return { query, page, interval, result, loading, loadingList, offline, error, refreshError, displayQuery,
    search: (value: string) => { setQuery(value); setPage(1); },
    goTo: (target: number) => { setPage(target); window.scrollTo({ top: 0, behavior: 'smooth' }); },
    refresh: () => refreshCurrent.current(),
    retry: () => setRevision(value => value + 1)
  };
}
