import { initials } from '@/lib/format';

export function Avatar({ name, src, className = 'size-8 text-xs' }) {
  const base = `shrink-0 rounded-full ${className}`;
  // Plain <img>: these come from our Supabase Storage bucket and are already small.
  // eslint-disable-next-line @next/next/no-img-element
  if (src) return <img src={src} alt="" className={`${base} object-cover`} />;
  return (
    <span aria-hidden="true" className={`${base} bg-avatar-gradient inline-flex items-center justify-center font-semibold text-white`}>
      {initials(name)}
    </span>
  );
}
