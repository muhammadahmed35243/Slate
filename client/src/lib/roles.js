// UI copy of the role matrix (proposal 4.3). It only hides things that won't work:
// Express (requireRole) and Postgres RLS are what actually enforce it.
const MATRIX = {
  'business.edit': ['owner'],
  'assistants.view': ['owner', 'manager'],
  'assistants.edit': ['owner', 'manager'],
  'records.delete': ['owner', 'manager'],
  'team.view': ['owner', 'manager'],
  'team.manage': ['owner'],
  'billing.manage': ['owner'],
};

export const can = (role, action) => Boolean(MATRIX[action]?.includes(role));

export const ROLE_LABELS = { owner: 'Owner', manager: 'Manager', staff: 'Front desk staff' };
