import { DropdownMenu } from 'radix-ui';
import { cn } from '@/lib/utils';
import { AppOptionsMenu } from './AppOptionsMenu';
import type { SupervisorSession } from './useSupervisor';

type HeaderProps = {
  offline: boolean;
  loading: boolean;
  label: string;
  refresh: () => void;
  canInstall: boolean;
  install: () => void;
  session: SupervisorSession | null;
  supervisorAvailable: boolean;
  busy: boolean;
  onOpenLogin: () => void;
  onLogout: () => void;
};

export function Header({
  offline,
  loading,
  label,
  refresh,
  canInstall,
  install,
  session,
  supervisorAvailable,
  busy,
  onOpenLogin,
  onLogout
}: HeaderProps) {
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

        <div className="header-options-slot">
          <AppOptionsMenu canInstall={canInstall} install={install} />
        </div>

        <div className="header-actions">
          <button
            id="liveSyncBtn"
            className={cn('live-pill', offline && 'is-stale', loading && 'syncing')}
            onClick={refresh}
            type="button"
            title="Actualizar existencias ahora"
          >
            <span className="live-dot" aria-hidden="true" />
            <span id="liveSyncLabel">{label}</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
          </button>

          {session ? (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger
                className="supervisor-profile-btn"
                aria-label={`Menú de supervisor, cédula ${session.cedula}`}
              >
                <span className="supervisor-avatar" aria-hidden="true">S</span>
                <span>Supervisor</span>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="header-dropdown supervisor-dropdown" align="end" sideOffset={8}>
                  <div className="supervisor-dropdown-head">
                    <div className="supervisor-dropdown-title-row">
                      <span className="supervisor-dropdown-role">Supervisor</span>
                      <span className="supervisor-dropdown-cedula">Cédula {session.cedula}</span>
                    </div>
                    <p className="supervisor-dropdown-status">
                      {session.persistent
                        ? 'Sesión guardada en este equipo (hasta 30 días)'
                        : `Sesión temporal · cierra tras ${session.idleTimeoutMinutes ?? 15} min de inactividad`}
                    </p>
                  </div>
                  <DropdownMenu.Separator className="header-dropdown-sep" />
                  <DropdownMenu.Item
                    className="header-dropdown-item is-danger"
                    disabled={busy}
                    onSelect={onLogout}
                  >
                    <span className="header-dropdown-item-copy">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                        <polyline points="16 17 21 12 16 7" />
                        <line x1="21" y1="12" x2="9" y2="12" />
                      </svg>
                      Cerrar sesión
                    </span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          ) : supervisorAvailable ? (
            <button
              id="btnSupervisorAccess"
              type="button"
              className="supervisor-access-btn"
              onClick={onOpenLogin}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
              </svg>
              <span>Acceso supervisor</span>
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
