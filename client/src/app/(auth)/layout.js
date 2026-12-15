import { Logo } from '@/components/layout/Logo';

export default function AuthLayout({ children }) {
  return (
    <div className="grid min-h-dvh md:grid-cols-[1.3fr_1fr]">
      <div className="flex flex-col justify-center bg-panel px-6 py-10 md:px-[10%]">
        <Logo />
        <p className="mt-8 hidden font-display text-4xl leading-tight font-semibold md:block">
          Your front desk,<br />always on shift.
        </p>
        <p className="mt-4 hidden max-w-sm text-muted md:block">
          Manage your assistant, conversations, leads and team from one place.
        </p>
      </div>
      <main className="flex flex-col justify-center px-6 py-10 md:px-[12%]">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
