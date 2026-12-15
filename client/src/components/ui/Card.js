export function Card({ title, action, className = '', children }) {
  return (
    <section className={`rounded-2xl border border-line/60 bg-white p-5 shadow-card ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="font-display text-base font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyState({ title, children, action }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// Failed request, with a retry button.
export function ErrorState({ error, onRetry }) {
  return (
    <div role="alert" className="rounded-2xl bg-danger-soft px-5 py-4 text-sm text-danger">
      {error.message}
      {onRetry && <button type="button" onClick={onRetry} className="ml-3 font-semibold underline">Try again</button>}
    </div>
  );
}
