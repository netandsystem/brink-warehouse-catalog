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

export function ThemeMenu() {
  const [theme, setTheme] = useState(initialTheme);
  return <div className="theme-menu">
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="theme-trigger" aria-label="Cambiar apariencia" title="Cambiar apariencia">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="theme-options" align="end" sideOffset={8}>
          <DropdownMenu.RadioGroup value={theme} onValueChange={value => {
            setTheme(value as Theme);
            applyTheme(value as Theme);
          }}>
            {Object.entries(themes).map(([value, label]) => <DropdownMenu.RadioItem className="theme-option" key={value} value={value}>{label}</DropdownMenu.RadioItem>)}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  </div>;
}
