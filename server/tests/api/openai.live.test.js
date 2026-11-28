import { chatCompletion } from '../../src/integrations/openai.js';
import { buildSystemPrompt, loadAssistantContext } from '../../src/services/prompt.service.js';
import { adminClient } from '../../src/config/supabase.js';

// Live OpenAI calls (tiny, gpt-4o-mini). Skipped automatically when no key is set.
const live = process.env.OPENAI_API_KEY ? describe : describe.skip;

live('OpenAI integration (live)', () => {
  test('answers from the prompt and stays grounded', async () => {
    const system = buildSystemPrompt({
      business: { name: 'Test Bakery', timezone: 'UTC', hours: { mon: [['08:00', '16:00']] } },
      assistant: {
        name: 'Bea',
        tone: 'friendly',
        services: [{ name: 'Birthday cake', price: 4000, duration_minutes: 30 }],
        faqs: [{ question: 'Do you deliver?', answer: 'Yes, within 5 km for Rs 300.' }],
      },
    });
    const { message, ms } = await chatCompletion({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: 'How much is delivery?' },
      ],
      maxTokens: 80,
    });
    expect(message.content).toMatch(/300/);
    expect(ms).toBeLessThan(15000);
  });

  test('loadAssistantContext builds a prompt for the seeded demo (if present)', async () => {
    const { data: demo } = await adminClient.from('businesses').select('id').eq('name', 'Sunrise Dental').maybeSingle();
    if (!demo) return; // demo not seeded on this database
    const ctx = await loadAssistantContext(demo.id);
    const p = buildSystemPrompt(ctx);
    expect(p).toContain('Sunrise Dental');
    expect(ctx.assistant.services.length).toBeGreaterThan(0);
    expect(ctx.assistant.faqs.length).toBeGreaterThan(0);
  });
});
