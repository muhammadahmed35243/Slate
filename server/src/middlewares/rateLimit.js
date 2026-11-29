import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

// Public widget endpoints are unauthenticated and some cost OpenAI money,
// so each visitor IP gets a budget. Disabled under tests.
const make = (windowMs, limit, message) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => env.NODE_ENV === 'test',
    handler: (_req, res) =>
      res.status(429).json({ error: { code: 'RATE_LIMITED', message } }),
  });

// Reading config / polling: generous.
export const publicReadLimit = make(60 * 1000, 120, 'Too many requests, slow down a little.');

// Starting conversations: stops bots from burning the business's monthly quota.
export const startConversationLimit = make(60 * 60 * 1000, 20, 'Too many new chats from this device. Try again later.');

// Sending messages (each one is an AI call).
export const sendMessageLimit = make(60 * 1000, 15, 'You are sending messages too quickly. Please wait a moment.');

// Public bookings (slot picker): enough for a family booking a few visits, not for a bot
// filling the calendar.
export const publicBookingLimit = make(60 * 60 * 1000, 10, 'Too many bookings from this device. Please call the business.');
