import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

export function SessionExpiryNotice({
  warning, deadline, busy, error, onContinue
}: {
  warning?: 'idle' | 'absolute';
  deadline?: number;
  busy: boolean;
  error: string;
  onContinue: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [dismissed, setDismissed] = useState<number>();
  const visible = Boolean(warning) && dismissed !== deadline;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (visible && !element.open) element.showModal();
    else if (!visible && element.open) element.close();
  }, [visible]);

  return (
    <dialog ref={dialog} className="sup-dialog sup-dialog-sm" aria-labelledby="session-expiry-title"
      onCancel={event => { event.preventDefault(); setDismissed(deadline); }}>
      <div className="sup-dialog-head">
        <h2 id="session-expiry-title">Tu sesión está por vencer</h2>
      </div>
      <div className="sup-dialog-body">
        <p className="sup-dialog-intro">
          {warning === 'idle'
            ? '¿Sigues trabajando? Puedes continuar la sesión. Si vence, tu borrador quedará en esta pestaña.'
            : 'Al llegar al límite de la sesión, tendrás que volver a ingresar para editar. Tu borrador quedará en esta pestaña.'}
        </p>
        {error && <p className="sup-form-error" role="alert">{error}</p>}
        <div className="sup-dialog-actions">
          <Button type="button" className="sup-btn-secondary" onClick={() => setDismissed(deadline)}>Cerrar aviso</Button>
          {warning === 'idle' && (
            <Button type="button" className="sup-btn-primary" disabled={busy} onClick={onContinue}>
              {busy ? 'Continuando…' : 'Continuar sesión'}
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}
