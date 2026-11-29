// Creates Slate's three subscription prices and a customer-portal configuration in
// STRIPE TEST MODE (idempotent).
//   npm run stripe:setup -w server            → prints the STRIPE_PRICE_* lines
//   npm run stripe:setup -w server -- --write → also writes them into server/.env
// Prices are found again by lookup_key, so re-running never creates duplicates.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Stripe from 'stripe';
import 'dotenv/config';

const key = process.env.STRIPE_SECRET_KEY;
if (!key) {
  console.error('STRIPE_SECRET_KEY is missing in server/.env');
  process.exit(1);
}
if (!key.startsWith('sk_test_')) {
  console.error('Refusing: this script only runs with a TEST key (sk_test_...).');
  process.exit(1);
}

const stripe = new Stripe(key);
const PLANS = [
  { plan: 'starter', name: 'Slate Starter', amount: 1900, env: 'STRIPE_PRICE_STARTER' },
  { plan: 'growth', name: 'Slate Growth', amount: 4900, env: 'STRIPE_PRICE_GROWTH' },
  { plan: 'pro', name: 'Slate Pro', amount: 9900, env: 'STRIPE_PRICE_PRO' },
];

const lines = [];
for (const p of PLANS) {
  const lookupKey = `slate_${p.plan}_monthly`;
  let price = (await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })).data[0];
  if (!price) {
    const product = await stripe.products.create({ name: p.name, metadata: { slate_plan: p.plan } });
    price = await stripe.prices.create({
      product: product.id,
      currency: 'usd',
      unit_amount: p.amount,
      recurring: { interval: 'month' },
      lookup_key: lookupKey,
      metadata: { slate_plan: p.plan },
    });
    console.log(`created ${p.name}: $${p.amount / 100}/month`);
  } else {
    console.log(`exists  ${p.name}: $${price.unit_amount / 100}/month`);
  }
  lines.push(`${p.env}=${price.id}`);
}

// The customer portal (card, invoices, cancel) needs a saved configuration, even in test mode.
const portals = await stripe.billingPortal.configurations.list({ is_default: true, limit: 1 });
if (portals.data.length) {
  console.log('exists  customer portal configuration');
} else {
  await stripe.billingPortal.configurations.create({
    business_profile: { headline: 'Slate billing' },
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
    },
  });
  console.log('created customer portal configuration');
}

console.log(`\n${lines.join('\n')}`);

if (process.argv.includes('--write')) {
  const file = fileURLToPath(new URL('../.env', import.meta.url));
  let text = readFileSync(file, 'utf8');
  for (const line of lines) {
    const [k] = line.split('=');
    text = new RegExp(`^${k}=.*$`, 'm').test(text) ? text.replace(new RegExp(`^${k}=.*$`, 'm'), line) : `${text.replace(/\n?$/, '\n')}${line}\n`;
  }
  writeFileSync(file, text);
  console.log('\nWritten to server/.env');
}
