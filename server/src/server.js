import app from './app.js';
import { env } from './config/env.js';
import { startLeadExpiryJob } from './jobs/leadExpiry.job.js';

app.listen(env.PORT, () => {
  console.log(`Slate API running on http://localhost:${env.PORT}/api`);
});

// Background jobs (D2 Fig. 14: New leads with no follow-up → Lost)
startLeadExpiryJob();
