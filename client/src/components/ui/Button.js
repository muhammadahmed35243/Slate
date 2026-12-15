import Link from 'next/link';
import { Spinner } from './Spinner';

const VARIANTS = {
  primary: 'bg-brand-gradient text-white shadow-card hover:brightness-110',
  dark: 'bg-ink text-white shadow-card hover:bg-ink/85',
  outline: 'border border-line bg-paper text-ink hover:bg-white',
  ghost: 'text-ink hover:bg-panel',
  danger: 'bg-danger text-white hover:brightness-110',
};
const SIZES = { sm: 'h-9 px-3 text-sm', md: 'h-11 px-5 text-sm' };

// Renders a link when href is given, otherwise a button. loading disables it and shows a spinner.
export function Button({ variant = 'primary', size = 'md', href, loading, className = '', children, ...props }) {
  const cls = `inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition disabled:opacity-60 ${VARIANTS[variant]} ${SIZES[size]} ${className}`;
  if (href) return <Link href={href} className={cls} {...props}>{children}</Link>;
  return (
    <button type="button" className={cls} {...props} disabled={loading || props.disabled}>
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  );
}
