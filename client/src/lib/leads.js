// UI copy of server/src/utils/leadStateMachine.js (D2 Figure 14). The server enforces it.
export const LEAD_STATUSES = [['new', 'New'], ['contacted', 'Contacted'], ['won', 'Won'], ['lost', 'Lost']];
export const NEXT = { new: ['contacted', 'lost'], contacted: ['won', 'lost'], won: [], lost: [] };
export const leadLabel = (status) => LEAD_STATUSES.find(([s]) => s === status)?.[1] ?? status;
