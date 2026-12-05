/** Prints fresh random keys for .env. Store them in a secret manager, never in git. */
import { randomBytes } from 'node:crypto';

const id = `k${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
console.log(`DATA_KEYS=${id}:${randomBytes(32).toString('base64')}`);
console.log(`DATA_ACTIVE_KEY_ID=${id}`);
console.log(`BLIND_INDEX_KEY=${randomBytes(32).toString('base64')}`);
