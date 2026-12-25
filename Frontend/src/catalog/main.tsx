import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Header } from './Header';
import { Banners } from './Banners';
import { InstallSheet } from './InstallSheet';
import { useInstall } from './useInstall';
import { useCatalog } from './useCatalog';
import { closeIcon, Packages, ProductList, ProductLocation, ProductPhoto, quantity, Stock, type Product } from './products';
import '@/styles/tailwind.css';
import '@/styles/catalog-shell.css';
import '@/styles/catalog.css';

function Catalog() {
  const data = useCatalog();
  const install = useInstall();
  const search = useRef<HTMLInputElement>(null);
  const detail = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<Product>();
  const [zoomed, setZoomed] = useState<Product>();
  const [closing, setClosing] = useState(false);
  const product = data.result?.products.find(item => item.sku === selected?.sku) ?? selected;
  const available = data.result?.locationsAvailable !== false;

  useEffect(() => {
    if (selected && detail.current && !detail.current.open) {
      detail.current.showModal();
      detail.current.scrollTop = 0;
    }
  }, [selected]);
  useEffect(() => {
    if (zoomed && image.current && !image.current.open) image.current.showModal();
  }, [zoomed]);
  useEffect(() => {
    if (!closing) return;
    const id = window.setTimeout(() => detail.current?.close(), 300);
    return () => clearTimeout(id);
  }, [closing]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.key === '/' && !detail.current?.open && !image.current?.open && document.activeElement !== search.current) {
        event.preventDefault();
        search.current?.focus();
      }
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);

  function close() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) detail.current?.close();
    else setClosing(true);
  }
  function backdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.currentTarget !== event.target) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
  }
  const interval = data.interval % 60 === 0 ? `${data.interval / 60}m` : `${data.interval}s`;
  const total = data.result?.products.length;

  return <>
    <div className="app-root"><section className="catalog-screen">
      <div className="sticky-shell">
        <Header offline={data.offline} loading={data.loading} label={data.offline ? 'Offline' : `En vivo · ${interval}`}
          refresh={() => { if (!data.loading) data.refresh(); }} canInstall={install.canInstall} install={install.install} />
        <div className="search-bar-wrap"><div className="search-inner">
          <div className="search-input-box">
            <span className="search-icon" aria-hidden="true"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></span>
            <Input ref={search} id="searchInput" className="search-input" type="search" maxLength={80} aria-label="Buscar por código o descripción" placeholder="Buscar por código o descripción..." value={data.query} onChange={event => data.search(event.target.value)} />
            <Button className={'search-clear' + (data.query.trim() ? ' visible' : '')} type="button" aria-label="Limpiar búsqueda" onClick={() => {data.search('');search.current?.focus();}}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
            </Button>
            <span className="kbd-hint" aria-hidden="true">/</span>
          </div>
          <span className="results-count" aria-live="polite">{total !== undefined && `${total} ${total === 1 ? 'ítem' : 'ítems'} · Pág. ${data.result?.page}`}</span>
        </div></div>
      </div>
      <Banners locationsAvailable={available} refreshError={data.refreshError} imagesAvailable={data.result?.imagesAvailable} />
      <main className="catalog-content"><div className="catalog-inner">
        <div className="catalog-actions"><a className="supervisor-link" href="/supervisor.html"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>Editar ubicaciones</a></div>
        <div id="catalogContainer">
          {data.result && total ? <ProductList products={data.result.products} query={data.displayQuery} available={available} loading={data.loadingList} open={setSelected} zoom={setZoomed} /> :
            <div className="empty-state">
              <span>{data.error ? 'No se pudieron consultar las existencias. Comprueba la conexión a la red interna.' : data.loading ? 'Consultando existencias del depósito 01…' : 'No se encontraron productos.'}</span>
              {data.error && <Button className="catalog-retry" type="button" onClick={data.retry}>Reintentar</Button>}
            </div>}
        </div>
        {data.result && (data.result.page > 1 || data.result.hasMore) && <nav className="pagination" aria-label="Páginas de productos">
          <span className="pagination-info">Página {data.result.page}{data.result.hasMore && ' · Más resultados disponibles'}</span>
          <div className="pagination-btns">
            <Button type="button" disabled={data.loading || data.result.page === 1} onClick={() => data.goTo(data.page - 1)}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>Anterior</Button>
            <Button type="button" disabled={data.loading || !data.result.hasMore} onClick={() => data.goTo(data.page + 1)}>Siguiente <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg></Button>
          </div>
        </nav>}
      </div></main>
    </section></div>
    <dialog className={'modal-card' + (closing ? ' is-closing' : '')} id="detailModal" ref={detail} aria-labelledby="modalSku modalDesc"
      onAnimationEnd={event => { if (event.target === event.currentTarget && event.animationName === 'product-detail-exit') detail.current?.close(); }}
      onClick={backdrop} onCancel={event => { event.preventDefault(); close(); }} onClose={() => {setClosing(false);setSelected(undefined);}}>
      {product && <>
        <div className="modal-head"><span className="modal-sku" id="modalSku">{product.sku}</span><Button className="modal-close" type="button" onClick={close} aria-label="Cerrar" autoFocus>{closeIcon}</Button></div>
        <ProductLocation location={product.location} available={available} />
        <ProductPhoto key={product.sku} product={product} detail onZoom={() => setZoomed(product)} />
        <div className="modal-body">
          <div className="modal-info"><div className="modal-copy">
            <div className="modal-desc" id="modalDesc">{product.description || product.sku}</div>
            {product.description2 && <div className="modal-description-secondary">{product.description2}</div>}
            <Packages product={product} />
          </div><Stock product={product} detail /></div>
          {product.requireBatchMultiples && <p className="modal-pack-rule">Venta en múltiplos de {quantity.format(product.quantityPerPackage)} unidades.</p>}
        </div>
      </>}
    </dialog>
    <dialog className="fullscreen-image" ref={image} aria-label="Imagen del producto" onClose={() => setZoomed(undefined)}>
      <Button className="modal-close" type="button" aria-label="Cerrar imagen" onClick={() => image.current?.close()}>{closeIcon}</Button>
      {zoomed && <img src={zoomed.imageUrl} alt={zoomed.description} onClick={() => image.current?.close()} />}
    </dialog>
    <InstallSheet {...install} />
  </>;
}

createRoot(document.getElementById('root')!).render(<Catalog />);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
