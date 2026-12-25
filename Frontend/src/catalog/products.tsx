import { Fragment, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fields, type Location } from '@/lib/location';
import { cn } from '@/lib/utils';

export type Product = {
  sku: string; description: string; description2?: string; quantity: number;
  quantityPerPackage: number; quantityPerBulk?: number; requireBatchMultiples: boolean;
  imageUrl?: string; location?: Location;
};
export const quantity = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2 });
export const closeIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>;
const chevron = <svg className="location-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;
export const zoomIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7" /></svg>;

export function ProductLocation({location, available}: {location?: Location; available: boolean}) {
  return <div className={cn('product-location', !location && 'is-unset')}>
    {location ? <span className="location-values">
      {fields.map(([key,label], index) => <Fragment key={key}>
        {index > 0 && chevron}
        <span className="location-step"><small>{label}</small><strong {...{['data-' + key]: ''}}>{location[key] ?? '—'}</strong></span>
      </Fragment>)}
    </span> : available ? 'Sin ubicación' : 'Ubicación no disponible'}
  </div>;
}

export function Packages({product}: {product: Product}) {
  return <span className="package-counts">
    <span>{quantity.format(product.quantityPerPackage)} UND/EMP</span>
    {!!product.quantityPerBulk && product.quantityPerBulk > 0 && <span>{quantity.format(product.quantityPerBulk)} UND/BULT</span>}
    {product.requireBatchMultiples && <span className="package-required" title="Venta en múltiplos del empaque">VTA/EMP</span>}
  </span>;
}

export function Stock({product, detail}: {product: Product; detail?: boolean}) {
  return <span className={cn(detail ? 'modal-stock' : 'dense-stock', product.quantity <= 0 && 'is-out')} aria-label="Existencias">
    <span>{quantity.format(product.quantity)}</span><span className="stock-unit">UND</span>
  </span>;
}

function Highlight({text, query}: {text: string; query: string}) {
  if (!query) return text;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.split(new RegExp(`(${escaped})`, 'gi')).map((part, index) =>
    index % 2 ? <mark key={index}>{part}</mark> : part);
}

export function ProductPhoto({product, onZoom, detail}: {product: Product; onZoom: () => void; detail?: boolean}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const available = !!product.imageUrl && failedUrl !== product.imageUrl;
  const image = available ? <img src={product.imageUrl} alt={detail ? product.description : ''} loading={detail ? 'eager' : 'lazy'} onError={() => setFailedUrl(product.imageUrl)} /> : "Sin foto";
  if (detail) return <Button className="modal-image-viewport" disabled={!available} onClick={onZoom} aria-label="Ampliar fotografía">
    <span className="modal-image">{image}</span>{available && <span className="zoom-hint-pill">{zoomIcon}</span>}
  </Button>;
  if (!available) return <span className="dense-thumb is-empty">{image}</span>;
  return <Button className="dense-thumb" aria-label={'Ver foto de ' + product.sku} onClick={event => { event.stopPropagation(); onZoom(); }}>{image}</Button>;
}

export function ProductList({products, query, available, loading, open, zoom}: {
  products: Product[]; query: string; available: boolean; loading: boolean;
  open: (product: Product) => void; zoom: (product: Product) => void;
}) {
  return <div className={cn('dense-list', loading && 'is-loading')}><table className="catalog-table" role="table" aria-label="Productos del depósito 01">
    <thead><tr>{['Imagen', 'Código', 'Ubicación', 'Descripción'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
    <tbody className="dense-rows" role="rowgroup">{products.map(product => <tr className="dense-row" role="row" key={product.sku} onClick={() => open(product)}>
      <td className="image-cell" role="cell"><div className="thumb-slot"><ProductPhoto product={product} onZoom={() => zoom(product)} /></div></td>
      <td className="sku-cell" role="cell"><Button className="row-open-btn" type="button" aria-haspopup="dialog"><Highlight text={product.sku} query={query} /></Button></td>
      <td className="location-cell" role="cell"><ProductLocation location={product.location} available={available} /></td>
      <td className="description-cell" role="cell"><div className="dense-info">
        <div className="dense-copy">
          <span className="dense-description"><Highlight text={product.description || "Sin descripción"} query={query} /></span>
          {product.description2 && <span className="dense-description-secondary"><Highlight text={product.description2} query={query} /></span>}
          <Packages product={product} />
        </div><Stock product={product} />
      </div></td>
    </tr>)}</tbody>
  </table></div>;
}
