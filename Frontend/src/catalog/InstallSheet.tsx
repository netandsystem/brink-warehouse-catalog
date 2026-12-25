export function InstallSheet({open, ios, toast, dismiss, install}: {open: boolean; ios: boolean; toast: string; dismiss: () => void; install: () => void}) {
 return <>
<div id="installBackdrop" className={open ? "install-backdrop open" : "install-backdrop"} onClick={dismiss}></div>
  <div id="installSheet" className={open ? "install-sheet open" : "install-sheet"} role="dialog" aria-modal="true" aria-labelledby="installSheetTitle" aria-hidden={!open} inert={!open}>
    <div className="install-sheet-handle"></div>
    <div className="install-sheet-head">
      <div className="install-sheet-icon" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M4 5h4v5.5h8V5h4v14h-4v-5H8v5H4V5z" fill="#ffffff" />
        </svg>
      </div>
      <div>
        <div id="installSheetTitle" className="install-sheet-title">Instalar Brink Despacho</div>
        <div id="installSheetDomain" className="install-sheet-domain">{location.host}</div>
      </div>
    </div>
    <div id="installIosSteps" className={ios ? "install-ios-steps visible" : "install-ios-steps"}>
      <div className="install-ios-step">
        <span className="install-step-num">1</span>
        <span>Toca el botón <strong>Compartir</strong> en la barra de Safari.</span>
      </div>
      <div className="install-ios-step">
        <span className="install-step-num">2</span>
        <span>Elige <strong>“Agregar a pantalla de inicio”</strong>.</span>
      </div>
    </div>
    <div className="install-sheet-actions">
      <button className="install-btn-secondary" onClick={dismiss} type="button">Ahora no</button>
      <button id="installSheetPrimary" className="install-btn-primary" onClick={install} style={{display: ios ? "none" : "block"}} type="button">Instalar aplicación</button>
    </div>
  </div>
  <div id="installToast" className={toast ? "install-toast show" : "install-toast"} role="status" aria-live="polite">{toast}</div>
 </>;
}
