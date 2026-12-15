const TONES = {
  neutral: 'bg-panel text-muted',
  good: 'bg-brand-soft text-brand',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-danger-soft text-danger',
};

export function Badge({ tone = 'neutral', children }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
}
