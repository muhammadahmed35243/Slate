export function PageHeader({ title, subtitle, children }) {
  return (
    <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3 md:px-8">
      <div>
        <h1 className="font-display text-xl font-semibold">{title}</h1>
        {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </header>
  );
}
