import { cn } from "@/lib/utils";
import { ThemeMenu } from "./ThemeMenu";

export function Header({offline, loading, label, refresh, canInstall, install}: {offline: boolean; loading: boolean; label: string; refresh: () => void; canInstall: boolean; install: () => void}) {
 return (
<header className="app-header">
          <div className="header-inner">
            <div className="header-left">
              <div className="header-mini-logo" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <path d="M4 5h4v5.5h8V5h4v14h-4v-5H8v5H4V5z" fill="#ffffff" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="header-title">Catálogo de Despacho</div>
                <div className="header-subtitle">Herramientas Brink · Depósito 01</div>
              </div>
            </div>
            <div className="header-actions">
              <ThemeMenu />
              <button id="liveSyncBtn" className={cn("live-pill", offline && "is-stale", loading && "syncing")} onClick={refresh} type="button" title="Actualizar existencias ahora">
                <span className="live-dot" aria-hidden="true"></span>
                <span id="liveSyncLabel">{label}</span>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                  <path d="M3 3v5h5" />
                  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                  <path d="M16 16h5v5" />
                </svg>
              </button>
              <button id="btnInstallHeader" className={cn("btn-install-header", canInstall && "visible")} onClick={install} type="button">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                Instalar
              </button>
            </div>
          </div>
        </header>
 );
}
