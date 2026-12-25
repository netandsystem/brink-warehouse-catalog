import { useState } from 'react';
import { DropdownMenu } from 'radix-ui';

const themes = { light: '☀ Claro', dark: '☾ Oscuro', system: '◐ Sistema' } as const;
type Theme = keyof typeof themes;

function applyTheme(value: Theme) {
  document.documentElement.dataset.theme = value;
  try { localStorage.setItem('catalog-theme', value); } catch { /* Storage can be disabled. */ }
}

function initialTheme(): Theme {
  try {
    const value = localStorage.getItem('catalog-theme');
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch { return 'system'; }
}

applyTheme(initialTheme());

export function AppOptionsMenu({ canInstall, install }: { canInstall: boolean; install: () => void }) {
  const [theme, setTheme] = useState(initialTheme);

  return (
    <div className="header-options-menu">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          className="header-options-trigger"
          aria-label="Opciones de aplicación"
          title={canInstall ? 'Apariencia e instalación disponible' : 'Cambiar apariencia'}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="12" cy="5" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="12" cy="19" r="1.8" />
          </svg>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="header-dropdown" align="end" sideOffset={8}>
            <DropdownMenu.Label className="header-dropdown-label">Apariencia</DropdownMenu.Label>
            <DropdownMenu.RadioGroup
              value={theme}
              onValueChange={value => {
                setTheme(value as Theme);
                applyTheme(value as Theme);
              }}
            >
              {Object.entries(themes).map(([value, label]) => (
                <DropdownMenu.RadioItem className="header-dropdown-item" key={value} value={value}>
                  <span>{label}</span>
                  <DropdownMenu.ItemIndicator className="header-dropdown-check">✓</DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
            {canInstall && (
              <>
                <DropdownMenu.Separator className="header-dropdown-sep" />
                <DropdownMenu.Item className="header-dropdown-item is-install" onSelect={install}>
                  <span className="header-dropdown-item-copy">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    Instalar aplicación
                  </span>
                </DropdownMenu.Item>
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
