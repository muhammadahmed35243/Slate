import * as team from '../services/team.service.js';

const mid = (req) => req.valid.params.memberId;

// GET /businesses/:businessId/team
export const list = async (req, res) => {
  res.json(await team.listTeam(req.business.id));
};

// POST /businesses/:businessId/team/invite  { email, role }
export const invite = async (req, res) => {
  res.status(201).json(await team.invite(req.business, req.valid.body, req.user));
};

// PATCH /businesses/:businessId/team/:memberId  { role }
export const changeRole = async (req, res) => {
  res.json(await team.changeRole(req.business.id, mid(req), req.valid.body.role, req.user.id));
};

// DELETE /businesses/:businessId/team/:memberId
export const remove = async (req, res) => {
  await team.removeMember(req.business.id, mid(req), { id: req.user.id, role: req.role });
  res.status(204).end();
};
