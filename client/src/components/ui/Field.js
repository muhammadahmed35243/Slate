import { useId } from 'react';

const control =
  'w-full rounded-xl border border-line bg-white px-4 text-sm text-ink shadow-card placeholder:text-muted/70 disabled:opacity-60 aria-invalid:border-danger';

// Label + control + hint/error, wired together for screen readers.
function Field({ label, error, hint, className = '', children }) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error || hint;
  return (
    <div className={className}>
      {label && <label htmlFor={id} className="mb-2 block text-sm font-medium">{label}</label>}
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? noteId : undefined })}
      {note && <p id={noteId} className={`mt-1.5 text-xs ${error ? 'text-danger' : 'text-muted'}`}>{note}</p>}
    </div>
  );
}

export function Input({ label, error, hint, className, ...props }) {
  return (
    <Field {...{ label, error, hint, className }}>
      {(a11y) => <input className={`${control} h-11`} {...a11y} {...props} />}
    </Field>
  );
}

export function Textarea({ label, error, hint, className, rows = 3, ...props }) {
  return (
    <Field {...{ label, error, hint, className }}>
      {(a11y) => <textarea rows={rows} className={`${control} py-3`} {...a11y} {...props} />}
    </Field>
  );
}

export function Select({ label, error, hint, className, children, ...props }) {
  return (
    <Field {...{ label, error, hint, className }}>
      {(a11y) => <select className={`${control} h-11`} {...a11y} {...props}>{children}</select>}
    </Field>
  );
}
