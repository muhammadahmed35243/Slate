// npm run seed -w server
// Creates (or rebuilds) the "Sunrise Dental" demo business used in the mockups:
// demo owner login, services, FAQs, an assistant, 2 weeks of conversations,
// leads across the pipeline, appointments and activity. Safe to re-run.
//
// Demo login: demo@sunrisedental.test / the SEED_DEMO_PASSWORD in server/.env
// (generated and saved there automatically on first run).

import { randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { adminClient as db } from '../src/config/supabase.js';

const DEMO_EMAIL = 'demo@sunrisedental.test';
const ENV_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();

// Deterministic randomness so every seed run produces the same demo.
let s = 20261128;
const rand = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (a, b) => Math.round(a + rand() * (b - a));

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

function demoPassword() {
  if (process.env.SEED_DEMO_PASSWORD) return process.env.SEED_DEMO_PASSWORD;
  const pw = randomBytes(12).toString('base64url');
  const current = readFileSync(ENV_PATH, 'utf8');
  appendFileSync(ENV_PATH, `${current.endsWith('\n') ? '' : '\n'}SEED_DEMO_PASSWORD=${pw}\n`);
  console.log('Generated a demo password and saved it to server/.env (SEED_DEMO_PASSWORD).');
  return pw;
}

async function findUserByEmail(email) {
  for (let page = 1; page < 50; page++) {
    const { users } = must(await db.auth.admin.listUsers({ page, perPage: 200 }));
    const hit = users.find((u) => u.email === email);
    if (hit || users.length < 200) return hit ?? null;
  }
  return null;
}

async function ensureOwner() {
  const password = demoPassword();
  const meta = { full_name: 'Sara Malik' };
  const existing = await findUserByEmail(DEMO_EMAIL);
  if (existing) {
    must(await db.auth.admin.updateUserById(existing.id, { password, user_metadata: meta, ban_duration: 'none' }));
    must(await db.from('profiles').update({ full_name: meta.full_name, is_active: true }).eq('id', existing.id));
    return existing.id;
  }
  const { user } = must(await db.auth.admin.createUser({ email: DEMO_EMAIL, password, email_confirm: true, user_metadata: meta }));
  return user.id;
}

// "YYYY-MM-DD" in Pakistan time, n days from today.
const pkDate = (offsetDays) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date(NOW + offsetDays * DAY));
const pkWeekday = (offsetDays) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Karachi', weekday: 'short' }).format(new Date(NOW + offsetDays * DAY));
const at = (offsetDays, hhmm) => new Date(`${pkDate(offsetDays)}T${hhmm}:00+05:00`).toISOString();

const SERVICES = [
  { name: 'Checkup & Consultation', description: 'Full oral exam with the dentist.', price: 1500, duration_minutes: 30 },
  { name: 'Teeth Cleaning', description: 'Scaling and polishing.', price: 3500, duration_minutes: 45 },
  { name: 'Tooth Filling', description: 'Tooth-coloured composite filling.', price: 4000, duration_minutes: 45 },
  { name: 'Teeth Whitening', description: 'In-clinic whitening session.', price: 15000, duration_minutes: 60 },
  { name: 'Root Canal Treatment', description: 'Single-tooth root canal.', price: 18000, duration_minutes: 90 },
];

const FAQS = [
  ['What are your opening hours?', 'Monday to Friday 9am to 1pm and 2pm to 6pm, Saturday 10am to 2pm. We are closed on Sundays.'],
  ['Do you accept walk-ins?', 'Yes, but booking ahead guarantees your slot. Walk-ins are seen when a dentist is free.'],
  ['Where are you located?', 'Plot 12, F-7 Markaz, Islamabad, opposite the main parking area.'],
  ['Do you treat children?', 'Yes, we see patients of all ages, including children from 3 years old.'],
  ['Which payment methods do you accept?', 'Cash, debit and credit cards, and bank transfer.'],
  ['Is parking available?', 'Yes, free parking is available right in front of the clinic.'],
];

const PEOPLE = [
  'Ali Khan', 'Ayesha Siddiqui', 'Hamza Raza', 'Fatima Noor', 'Usman Tariq', 'Zainab Ahmed', 'Bilal Hussain',
  'Hira Javed', 'Omar Farooq', 'Mariam Iqbal', 'Saad Qureshi', 'Amna Sheikh', 'Danish Mirza', 'Sana Butt',
  'Fahad Aslam', 'Iqra Rehman', 'Kamran Shah', 'Nida Akhtar', 'Rizwan Haider', 'Mehwish Anwar', 'Talha Saeed',
  'Rabia Yousaf', 'Asad Mehmood', 'Laiba Zafar',
];

const OPENERS = [
  ['How much does teeth cleaning cost?', 'Teeth cleaning is Rs 3,500 and takes about 45 minutes. Would you like me to book a slot?'],
  ['Are you open on Saturday?', 'Yes! On Saturdays we are open from 10am to 2pm. Shall I check available times for you?'],
  ['I have a toothache, can I come in today?', 'Sorry to hear that. I can book you a checkup. Our next free slot is this afternoon. Would that work?'],
  ['Do you do whitening?', 'We do. An in-clinic whitening session is Rs 15,000 and takes about an hour. Want me to book one?'],
  ['Where is the clinic?', 'We are at Plot 12, F-7 Markaz, Islamabad, with free parking in front. Anything else I can help with?'],
  ['Do you treat kids?', 'Yes, we see children from 3 years old. Would you like to book a checkup for your child?'],
];

async function seed() {
  console.log('Seeding Sunrise Dental demo…');
  const ownerId = await ensureOwner();

  // Rebuild from scratch: owned businesses cascade-delete everything below them.
  must(await db.from('businesses').delete().eq('owner_id', ownerId));

  const business = must(
    await db.rpc('create_business', {
      p_owner: ownerId,
      p_data: {
        name: 'Sunrise Dental',
        category: 'Dental clinic',
        website_url: 'https://sunrisedental.example',
        address: 'Plot 12, F-7 Markaz, Islamabad',
        lat: 33.7215,
        lng: 73.0563,
        phone: '+92 51 2345678',
        timezone: 'Asia/Karachi',
        hours: {
          mon: [['09:00', '13:00'], ['14:00', '18:00']],
          tue: [['09:00', '13:00'], ['14:00', '18:00']],
          wed: [['09:00', '13:00'], ['14:00', '18:00']],
          thu: [['09:00', '13:00'], ['14:00', '18:00']],
          fri: [['09:00', '13:00'], ['14:00', '18:00']],
          sat: [['10:00', '14:00']],
        },
      },
    }),
  );
  const bid = business.id;
  must(await db.from('activity_log').update({ created_at: new Date(NOW - 15 * DAY).toISOString() }).eq('business_id', bid));

  const services = must(await db.from('services').insert(SERVICES.map((x) => ({ ...x, business_id: bid }))).select());
  const faqs = must(
    await db.from('faqs').insert(FAQS.map(([question, answer]) => ({ business_id: bid, question, answer }))).select(),
  );

  const [assistant] = must(
    await db
      .from('assistants')
      .insert({
        business_id: bid,
        name: 'Sunny',
        tone: 'friendly',
        greeting_message: 'Hi! I am Sunny from Sunrise Dental. How can I help you today?',
      })
      .select(),
  );
  must(await db.from('assistant_faqs').insert(faqs.map((f) => ({ assistant_id: assistant.id, faq_id: f.id }))));
  must(await db.from('assistant_services').insert(services.map((x) => ({ assistant_id: assistant.id, service_id: x.id }))));

  // ---- 24 conversations over the last 14 days ----
  const convRows = PEOPLE.map((name, i) => {
    // ~60% this week, ~40% last week, so the dashboard shows healthy growth
    const hoursAgo = i < 15 ? between(1, 7 * 24 - 2) : between(7 * 24 + 1, 14 * 24 - 2);
    const startedAt = new Date(NOW - hoursAgo * 60 * 60 * 1000);
    return {
      business_id: bid,
      assistant_id: assistant.id,
      visitor_name: name,
      visitor_contact: i % 3 === 0 ? `${name.split(' ')[0].toLowerCase()}@mail.test` : `+92 3${between(0, 4)}${between(10, 99)} ${between(1000000, 9999999)}`,
      channel: rand() < 0.25 ? 'voice' : 'chat',
      status: rand() < 0.6 ? 'resolved' : 'open',
      started_at: startedAt.toISOString(),
      last_message_at: startedAt.toISOString(),
    };
  });
  const conversations = must(await db.from('conversations').insert(convRows).select());

  const messages = [];
  conversations.forEach((c) => {
    const [q, a] = pick(OPENERS);
    let t = new Date(c.started_at).getTime();
    const push = (sender, content, response_ms = null) => {
      t += between(20, 90) * 1000;
      messages.push({ conversation_id: c.id, business_id: bid, sender, content, response_ms, created_at: new Date(t).toISOString() });
    };
    push('visitor', q);
    push('assistant', a, between(700, 2600));
    push('visitor', rand() < 0.5 ? 'Yes please.' : 'Okay, thanks!');
    push('assistant', 'Great! Could you share your name and phone number so we can confirm?', between(600, 2200));
  });
  must(await db.from('messages').insert(messages));

  // ---- leads for ~2/3 of conversations, spread across the pipeline ----
  const statuses = ['new', 'new', 'contacted', 'contacted', 'won', 'won', 'won', 'lost'];
  const leadRows = conversations
    .filter((_, i) => i % 3 !== 2)
    .map((c, i) => {
      const createdAt = new Date(new Date(c.started_at).getTime() + 5 * 60 * 1000).toISOString();
      return {
        business_id: bid,
        conversation_id: c.id,
        name: c.visitor_name,
        contact: c.visitor_contact,
        service_id: pick(services).id,
        status: pick(statuses),
        created_at: createdAt,
        status_changed_at: createdAt,
      };
    });
  const leads = must(await db.from('leads').insert(leadRows).select());

  // ---- appointments for won leads: some already done, some upcoming ----
  const slots = ['10:00', '11:00', '12:00', '14:30', '15:30', '16:30'];
  const used = new Set();
  const slotFor = (offset) => {
    for (let d = offset; ; d += offset < 0 ? -1 : 1) {
      if (pkWeekday(d) === 'Sun') continue;
      for (const hh of slots) {
        const iso = at(d, hh);
        if (!used.has(iso)) {
          used.add(iso);
          return iso;
        }
      }
    }
  };
  const won = leads.filter((l) => l.status === 'won');
  const apptRows = won.map((l, i) => {
    const upcoming = i % 2 === 0;
    return {
      business_id: bid,
      lead_id: l.id,
      service_id: l.service_id,
      scheduled_at: slotFor(upcoming ? between(1, 6) : -between(1, 6)),
      status: upcoming ? 'scheduled' : 'completed',
      created_at: new Date(new Date(l.created_at).getTime() + 2 * 60 * 1000).toISOString(),
    };
  });
  must(await db.from('appointments').insert(apptRows));

  // ---- activity feed ----
  const activity = [
    ...leads.map((l) => ({ business_id: bid, type: 'lead.created', summary: `New lead: ${l.name}`, created_at: l.created_at })),
    ...apptRows.map((a, i) => ({
      business_id: bid,
      actor_id: null,
      type: 'appointment.booked',
      summary: `${won[i].name} booked ${services.find((x) => x.id === a.service_id).name}`,
      created_at: a.created_at,
    })),
  ];
  must(await db.from('activity_log').insert(activity));

  console.log(`Done: business ${bid}`);
  console.log(`  widget key   ${business.widget_key}`);
  console.log(`  ${services.length} services, ${faqs.length} FAQs, 1 assistant`);
  console.log(`  ${conversations.length} conversations, ${messages.length} messages, ${leads.length} leads, ${apptRows.length} appointments`);
  console.log(`Log in as ${DEMO_EMAIL} with SEED_DEMO_PASSWORD from server/.env`);
}

seed().catch((err) => {
  console.error('Seed failed:', err.message ?? err);
  process.exit(1);
});
