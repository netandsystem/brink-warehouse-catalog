import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fields, locationOptions, type Location, type LocationInput, type LocationKey } from '@/lib/location';

export type LocationRow = Location & { sku: string; description: string; version?: string | null };
export type Save = (rows: LocationInput[]) => Promise<string | undefined>;

export function ProductTitle({row}: {row: LocationRow}) {
  return <span><small className="sku">SKU {row.sku}</small>{row.description || row.sku}</span>;
}

function LocationField({name, label, value, onChange, disabled, autoFocus}: {
  name: LocationKey; label: string; value: string; onChange: (value: string) => void; disabled: boolean; autoFocus: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(true);
  const [active, setActive] = useState(-1);
  const options = locationOptions[name].filter(option => all || option.includes(value.trim().toUpperCase()));

  function choose(option: string) {
    onChange(option);
    setOpen(false);
    setActive(-1);
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { setAll(true); setOpen(true); }
      const next = Math.max(0, Math.min(options.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1)));
      setActive(next);
      document.getElementById(`${id}-option-${next}`)?.scrollIntoView({block: 'nearest'});
    }
    if (event.key === 'Enter' && open && options[active]) {
      event.preventDefault();
      choose(options[active]);
    }
  }

  return <div><label htmlFor={id}>{label}</label>
    <div className="location-select">
      <Input name={name} id={id} value={value} disabled={disabled} autoFocus={autoFocus} autoComplete="off" maxLength={32}
        inputMode={name === 'aisle' ? 'text' : 'numeric'} autoCapitalize={name === 'aisle' ? 'characters' : undefined}
        role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={id + '-list'}
        aria-activedescendant={open && options[active] ? `${id}-option-${active}` : undefined}
        onChange={event => {onChange(event.target.value);setOpen(true);setAll(false);setActive(-1);}}
        onClick={() => { if (!open) {setAll(true);setActive(-1);setOpen(true);} }}
        onBlur={() => setOpen(false)} onKeyDown={keyDown} />
      <Button type="button" className="location-toggle" tabIndex={-1} disabled={disabled} aria-label={'Mostrar opciones de ' + label.toLowerCase()}
        onPointerDown={event => event.preventDefault()} onClick={() => {
          document.getElementById(id)?.focus({preventScroll:true});
          setActive(-1);setAll(true);setOpen(!open);
        }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></Button>
      <div id={id + '-list'} className="location-options" role="listbox" aria-label={'Opciones de ' + label.toLowerCase()} hidden={!open}>
        {options.length ? options.map((option, index) => <div key={option} id={`${id}-option-${index}`} role="option"
          className={active === index ? 'active' : undefined} aria-selected={option === value}
          onPointerDown={event => event.preventDefault()} onClick={() => choose(option)}>{option}</div>) : <p className="location-no-results">Sin resultados</p>}
      </div>
    </div>
  </div>;
}

export function LocationEditor({products, batch = false, saving, save, cancel}: {
  products: LocationRow[]; batch?: boolean; saving: boolean; save: Save; cancel: () => void;
}) {
  const [values,setValues] = useState<Location>(batch ? {} : products[0]);
  const [feedback,setFeedback] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const rows: LocationInput[] = [];
    for (const product of products) {
      const row: LocationInput = {sku: product.sku, expectedVersion: product.version ?? null};
      for (const [key,label] of fields) {
        const selected = values[key]?.trim() || (batch ? product[key] : '') || '';
        const value = key === 'aisle' ? selected.toUpperCase() : selected;
        if (value && !locationOptions[key].includes(value)) {
          setFeedback(`Selecciona una opción válida para ${label.toLowerCase()} del SKU ${product.sku}.`);
          return;
        }
        row[key] = value;
      }
      const filled = fields.filter(([key]) => row[key]).length;
      if (filled !== 4 && (batch || filled !== 0)) {
        setFeedback(`Completa almacén, pasillo, casilla y nivel del SKU ${product.sku}.`);
        return;
      }
      if (filled === 0 && !product.aisle) {setFeedback('El producto ya está sin ubicación.');return;}
      rows.push(row);
    }
    if (batch && !fields.some(([key]) => values[key]?.trim())) {setFeedback('Completa al menos un campo.');return;}
    setFeedback('Guardando…');
    setFeedback(await save(rows) ?? '');
  }
  return <form className="location-editor" onSubmit={submit} onKeyDown={event => {if (event.key === 'Escape' && !batch && !saving) cancel();}}>
    {batch ? <p>Deja en blanco los campos que quieras conservar. Si un producto no tiene ubicación, completa los cuatro campos.</p> : <ProductTitle row={products[0]} />}
    <div className="location-fields">{fields.map(([name,label], index) => <LocationField key={name} name={name} label={label}
      disabled={saving} autoFocus={index === 0} value={values[name] ?? ''} onChange={value => setValues(current => ({...current,[name]:value}))} />)}</div>
    <p className="form-feedback" role="status">{feedback}</p>
    <div className="form-actions"><Button type="button" className="secondary" disabled={saving} onClick={cancel}>Cancelar</Button>
      <Button type="submit" className="primary" disabled={saving}>{batch ? `Guardar en ${products.length}` : 'Guardar'}</Button></div>
  </form>;
}
