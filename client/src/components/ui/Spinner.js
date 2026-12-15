export function Spinner({ className = 'size-5' }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
    />
  );
}

export function PageLoader({ label = 'Loading' }) {
  return (
    <div role="status" className="flex min-h-60 items-center justify-center gap-3 text-sm text-muted">
      <Spinner /> {label}
    </div>
  );
}
