import Link from 'next/link';

export function Logo({ href = '/' }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5 font-display text-lg font-semibold">
      <span aria-hidden="true" className="bg-brand-gradient flex size-7 items-center justify-center rounded-lg text-sm text-white">S</span>
      Slate
    </Link>
  );
}
