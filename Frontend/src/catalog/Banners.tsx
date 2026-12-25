export function Banners({locationsAvailable, refreshError, imagesAvailable}: {locationsAvailable: boolean; refreshError: boolean; imagesAvailable?: boolean}) {
 return (
<div className="banner-stack">
        <div id="locationsWarning" className="location-service-warning banner-inner" role="status" hidden={locationsAvailable}>Las ubicaciones no están disponibles. Las existencias del catálogo siguen disponibles.</div>
        <div id="refreshWarning" className="images-warning banner-inner" role="status" hidden={!refreshError}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          No se pudieron actualizar las existencias. Se muestran los últimos datos disponibles.
        </div>
        <div id="imagesWarning" className="images-warning banner-inner" role="status" hidden={imagesAvailable !== false}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
          </svg>
          Las imágenes no están disponibles en este momento.
        </div>
      </div>
 );
}
