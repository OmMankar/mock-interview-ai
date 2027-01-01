import { useEffect, useId, useRef } from 'react';

export function Button({ variant = 'primary', busy = false, disabled, className = '', ...props }) {
  return <button type="button" className={`btn-${variant} ${className}`}
    disabled={disabled || busy} aria-busy={busy} {...props} />;
}

export function Panel({ className = '', ...props }) {
  return <section className={`card p-6 sm:p-8 ${className}`} {...props} />;
}

export function SearchField({ label, ...props }) {
  return <input type="search" className="input" aria-label={label} placeholder={label + '…'} {...props} />;
}

export function ConfirmDialog({ title, children, action, onConfirm, onCancel }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={onCancel} className="card m-auto p-6 max-w-sm">
      <h3 id={id} className="text-xl font-bold">{title}</h3>
      <p className="my-4">{children}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button variant="danger" onClick={onConfirm}>{action}</Button>
      </div>
    </dialog>
  );
}

export function Skeleton({ label }) {
  return <div role="status" className="skeleton"><span className="sr-only">{label}</span></div>;
}
