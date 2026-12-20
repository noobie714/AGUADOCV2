import type { FastifyPluginAsync } from 'fastify';
import { CURRENT_TERMS_VERSION } from '@aguadoc/shared';

const TERMS = `
AguaDoc Terms & Agreement (Version ${CURRENT_TERMS_VERSION})

1. Service. AguaDoc provides water refill and new container delivery / walk-in services in Lapu-Lapu City, Cebu.

2. Orders. Customers are responsible for accurate delivery pins, contact numbers, and empty jug availability for refill orders.

3. Payments. Online payments are processed via Xendit (GCash / Maya / cards). COD and walk-in payments are settled with station staff or riders.

4. Credit (Utang). Walk-in credit accounts are separate from app logins. Credit agreements may be printed and signed at the station. Balances must be settled per station policy.

5. Privacy. We store account, order, and location data needed to fulfill deliveries. Rider GPS is shared only during active deliveries.

6. Liability. AguaDoc is not liable for delays caused by weather, traffic, incorrect pins, or unavailable empty containers.

7. Acceptance. Creating an account or signing a credit agreement constitutes acceptance of this version of the Terms.
`.trim();

export const termsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async () => ({
    version: CURRENT_TERMS_VERSION,
    content: TERMS,
  }));

  app.get('/credit-agreement', async (request) => {
    const q = request.query as { name?: string; address?: string; balance?: string };
    const content = `
AguaDoc Walk-in Credit Agreement

Customer: ${q.name ?? '________________'}
Address: ${q.address ?? '________________'}
Outstanding / Credit Limit reference: ${q.balance ?? '₱________'}

I agree to settle outstanding balances with AguaDoc Refilling Station under station credit policy.
I acknowledge that credit accounts are station ledger accounts and may be linked to an app user only by mutual consent.

Signature: ________________    Date: ________
`.trim();
    return { content, version: CURRENT_TERMS_VERSION };
  });
};
