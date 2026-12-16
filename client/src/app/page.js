import { Logo } from '@/components/layout/Logo';
import { Button } from '@/components/ui/Button';
import { WebsiteStart } from '@/components/landing/WebsiteStart';

const FACTS = [
  ['24/7', 'Answers visitors'],
  ['Chat + voice', 'One assistant, two channels'],
  ['Free', '50 conversations a month'],
];

const FEATURES = [
  ['Built from your site', 'Slate reads your existing website and fills in your services, hours and FAQs for you to review.'],
  ['Every chat becomes a lead', 'Conversations are organized automatically, so nothing your customers ask gets lost.'],
  ['Your whole team, one place', 'Owners, managers and front desk staff each see exactly what they need.'],
];

// Same numbers as server/src/config/plans.js
const PLANS = [
  ['Free', 0, ['50 conversations a month', '1 assistant', '2 team seats']],
  ['Starter', 19, ['150 conversations a month', '1 assistant', '2 team seats']],
  ['Growth', 49, ['500 conversations a month', '1 assistant', '5 team seats']],
  ['Pro', 99, ['Unlimited conversations', '3 assistants', 'Unlimited seats']],
];

export default function LandingPage() {
  return (
    <>
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-6">
        <Logo />
        <nav aria-label="Main" className="hidden gap-8 text-sm md:flex">
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
        </nav>
        <div className="flex gap-2">
          <Button href="/login" variant="outline" size="sm">Log in</Button>
          <Button href="/signup" variant="dark" size="sm">Try it free</Button>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-7xl items-center gap-12 px-6 py-16 lg:grid-cols-2 lg:py-24">
          <div>
            <h1 className="font-display text-4xl leading-tight font-semibold sm:text-5xl lg:text-6xl">The front desk that never clocks out.</h1>
            <p className="mt-6 max-w-md text-lg text-muted">
              Slate reads your website, learns your services and hours, then answers questions and books appointments for you.
            </p>
            <WebsiteStart />
            <dl className="mt-10 flex flex-wrap gap-x-10 gap-y-5">
              {FACTS.map(([value, label]) => (
                <div key={label} className="flex flex-col-reverse">
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className="font-display text-xl font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div aria-label="Example conversation" role="img" className="mx-auto w-full max-w-sm rounded-2xl border border-line bg-white p-5 text-sm shadow-card">
            <div className="flex items-center gap-3 border-b border-line pb-4">
              <span className="bg-avatar-gradient size-9 rounded-full" />
              <div>
                <p className="font-semibold">Front desk assistant</p>
                <p className="text-xs text-brand">Online now</p>
              </div>
            </div>
            <div className="mt-4 space-y-3">
              <p className="mr-10 rounded-xl bg-bubble px-4 py-3">Hi! How can I help today?</p>
              <p className="ml-10 rounded-xl bg-ink px-4 py-3 text-white">Do you have any openings this Friday?</p>
              <p className="mr-10 rounded-xl bg-bubble px-4 py-3">Yes, 10am and 2:30pm are open. Want me to book one?</p>
            </div>
          </div>
        </section>

        <section id="features" className="border-y border-line">
          <div className="mx-auto grid max-w-7xl md:grid-cols-3 md:divide-x md:divide-line">
            {FEATURES.map(([title, text]) => (
              <div key={title} className="px-6 py-8">
                <h2 className="font-display font-semibold">{title}</h2>
                <p className="mt-2 max-w-xs text-sm text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="pricing" className="mx-auto max-w-7xl px-6 py-20">
          <h2 className="font-display text-3xl font-semibold">Pricing</h2>
          <p className="mt-2 text-muted">Start free. Upgrade when you need more conversations or seats.</p>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {PLANS.map(([name, price, items]) => (
              <div key={name} className="rounded-2xl border border-line/60 bg-white p-6 shadow-card">
                <h3 className="font-display font-semibold">{name}</h3>
                <p className="mt-2"><span className="font-display text-3xl font-semibold">${price}</span><span className="text-sm text-muted"> / month</span></p>
                <ul className="mt-5 space-y-2 text-sm text-muted">{items.map((i) => <li key={i}>{i}</li>)}</ul>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-line px-6 py-8 text-center text-sm text-muted">Slate. AI front desk for small businesses.</footer>
    </>
  );
}
