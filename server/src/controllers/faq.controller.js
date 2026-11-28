import * as faqService from '../services/faq.service.js';

const bid = (req) => req.business.id;

// GET /businesses/:businessId/faqs?search=
export const list = async (req, res) => {
  res.json(await faqService.listFaqs(bid(req), req.valid.query.search));
};

// GET /businesses/:businessId/faqs/:faqId
export const get = async (req, res) => {
  res.json(await faqService.getFaq(bid(req), req.valid.params.faqId));
};

// POST /businesses/:businessId/faqs
export const create = async (req, res) => {
  const [faq] = await faqService.createFaqs(bid(req), [req.valid.body], req.user.id);
  res.status(201).json(faq);
};

// POST /businesses/:businessId/faqs/bulk  { items: [...] } (e.g. from website import)
export const createBulk = async (req, res) => {
  res.status(201).json(await faqService.createFaqs(bid(req), req.valid.body.items, req.user.id));
};

// PATCH /businesses/:businessId/faqs/:faqId
export const update = async (req, res) => {
  res.json(await faqService.updateFaq(bid(req), req.valid.params.faqId, req.valid.body));
};

// DELETE /businesses/:businessId/faqs/:faqId
export const remove = async (req, res) => {
  await faqService.deleteFaq(bid(req), req.valid.params.faqId);
  res.status(204).end();
};
