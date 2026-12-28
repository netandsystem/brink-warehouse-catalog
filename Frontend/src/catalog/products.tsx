import { Fragment, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fields, type Location } from '@/lib/location';
import { cn } from '@/lib/utils';

export type ProductLocationData = Location & { version?: string | null };

export type Product = {
  sku: string;
  description: string;
  description2?: string;
  brand?: string;
  quantity: number;
  quantityPerPackage: number;
  quantityPerBulk?: number;
  requireBatchMultiples: boolean;
  imageUrl?: string;
  location?: ProductLocationData | null;
};

export const quantity = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2 });
export const closeIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>;
const chevron = <svg className="location-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;
export const zoomIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7" /></svg>;
export const editIcon = <svg className="location-edit-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1z" /></svg>;

export function ProductLocation({
  location,
  available,
  sku,
  onEdit
}: {
  location?: ProductLocationData | null;
  available: boolean;
  sku?: string;
  onEdit?: () => void;
}) {
  const values = location ? (
    <span className="location-values">
      {fields.map(([key, label], index) => (
        <Fragment key={key}>
          {index > 0 && chevron}
          <span className="location-step">
            <small>{label}</small>
            <strong {...{ ['data-' + key]: '' }}>{location[key] ?? '—'}</strong>
          </span>
        </Fragment>
      ))}
    </span>
  ) : null;

  if (onEdit && available) {
    if (!location) {
      return (
        <div className="product-location is-unset is-editable">
          <button
            type="button"
            className="location-unset-btn"
            aria-label={sku ? `Asignar ubicación a ${sku}` : 'Asignar ubicación'}
            onClick={event => {
              event.stopPropagation();
              onEdit();
            }}
          >
            {editIcon}
            <span>Asignar ubicación</span>
          </button>
        </div>
      );
    }
    return (
      <div className="product-location is-editable">
        <button
          type="button"
          className="location-edit-trigger"
          aria-label={sku ? `Editar ubicación de ${sku}` : 'Editar ubicación'}
          onClick={event => {
            event.stopPropagation();
            onEdit();
          }}
        >
          {values}
          <span className="location-edit-strip">
            {editIcon}
            <span>Editar</span>
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className={cn('product-location', !location && 'is-unset')}>
      {values ?? (available ? 'Sin ubicación' : 'Ubicación no disponible')}
    </div>
  );
}

export function Packages({ product }: { product: Product }) {
  return (
    <span className="package-counts">
      <span>{quantity.format(product.quantityPerPackage)} UND/EMP</span>
      {!!product.quantityPerBulk && product.quantityPerBulk > 0 && <span>{quantity.format(product.quantityPerBulk)} UND/BULT</span>}
      {product.requireBatchMultiples && <span className="package-required" title="Venta en múltiplos del empaque">VTA/EMP</span>}
    </span>
  );
}

export function Stock({ product, detail }: { product: Product; detail?: boolean }) {
  const isOut = product.quantity <= 0;
  return (
    <span className={cn(detail ? 'modal-stock' : 'dense-stock', isOut && 'is-out')} aria-label="Existencias">
      <span className="stock-amount">
        <span>{quantity.format(product.quantity)}</span>
        <span className="stock-unit">UND</span>
      </span>
      <span className={cn('stock-badge', isOut ? 'is-out' : 'is-available')}>
        {isOut ? 'Agotado' : 'Stock'}
      </span>
    </span>
  );
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return text;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.split(new RegExp(`(${escaped})`, 'gi')).map((part, index) =>
    index % 2 ? <mark key={index}>{part}</mark> : part
  );
}

export function ProductPhoto({
  product,
  onZoom,
  detail,
  disableZoom = false
}: {
  product: Product;
  onZoom: () => void;
  detail?: boolean;
  disableZoom?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const available = !!product.imageUrl && failedUrl !== product.imageUrl;
  const image = available ? (
    <img src={product.imageUrl} alt={detail ? product.description : ''} loading={detail ? 'eager' : 'lazy'} onError={() => setFailedUrl(product.imageUrl)} />
  ) : 'Sin foto';
  if (detail) {
    return (
      <Button className="modal-image-viewport" disabled={!available} onClick={onZoom} aria-label="Ampliar fotografía">
        <span className="modal-image">{image}</span>
        {available && <span className="zoom-hint-pill">{zoomIcon}</span>}
      </Button>
    );
  }
  if (!available) return <span className="dense-thumb is-empty">{image}</span>;
  if (disableZoom) return <span className="dense-thumb">{image}</span>;
  return (
    <Button
      className="dense-thumb"
      aria-label={'Ver foto de ' + product.sku}
      onClick={event => {
        event.stopPropagation();
        onZoom();
      }}
    >
      {image}
    </Button>
  );
}

export function ProductList({
  products,
  query,
  available,
  loading,
  open,
  zoom,
  batchMode = false,
  selectedSkus,
  onToggleSelect,
  onEditLocation
}: {
  products: Product[];
  query: string;
  available: boolean;
  loading: boolean;
  open: (product: Product) => void;
  zoom: (product: Product) => void;
  batchMode?: boolean;
  selectedSkus?: ReadonlySet<string>;
  onToggleSelect?: (product: Product) => void;
  onEditLocation?: (product: Product) => void;
}) {
  return (
    <div className={cn('dense-list', loading && 'is-loading', batchMode && 'is-batch')}>
      <table className="catalog-table" role="table" aria-label="Productos del depósito 01">
        <thead>
          <tr>
            {batchMode && <th scope="col" className="select-col" aria-label="Seleccionar" />}
            <th scope="col" className="image-col">Imagen</th>
            <th scope="col" className="sku-col">Código</th>
            <th scope="col" className="location-col">Ubicación</th>
            <th scope="col" className="description-col">Descripción</th>
            <th scope="col" className="stock-col">Disponibilidad</th>
          </tr>
        </thead>
        <tbody className="dense-rows" role="rowgroup">
          {products.map(product => {
            const picked = !!selectedSkus?.has(product.sku);
            return (
              <tr
                className={cn('dense-row', batchMode && 'is-batch-row', picked && 'is-selected')}
                role="row"
                key={product.sku}
                onClick={() => (batchMode ? onToggleSelect?.(product) : open(product))}
              >
                {batchMode && (
                  <td className="select-cell" role="cell">
                    <input
                      type="checkbox"
                      className="row-select-checkbox"
                      checked={picked}
                      aria-label={`Seleccionar SKU ${product.sku}`}
                      onClick={event => event.stopPropagation()}
                      onChange={() => onToggleSelect?.(product)}
                    />
                  </td>
                )}
                <td className="image-cell" role="cell">
                  <div className="thumb-slot">
                    <ProductPhoto product={product} disableZoom={batchMode} onZoom={() => zoom(product)} />
                  </div>
                </td>
                <td className="sku-cell" role="cell">
                  <Button className="row-open-btn" type="button" aria-haspopup={batchMode ? undefined : 'dialog'}>
                    <Highlight text={product.sku} query={query} />
                  </Button>
                </td>
                <td className="location-cell" role="cell">
                  <ProductLocation
                    location={product.location}
                    available={available}
                    sku={product.sku}
                    onEdit={!batchMode && onEditLocation ? () => onEditLocation(product) : undefined}
                  />
                </td>
                <td className="description-cell" role="cell">
                  <div className="dense-info">
                    <div className="dense-copy">
                      <span className="dense-description">
                        <Highlight text={product.description || 'Sin descripción'} query={query} />
                      </span>
                    </div>
                  </div>
                </td>
                <td className="stock-cell" role="cell">
                  <Stock product={product} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
