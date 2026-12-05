import { loadConfig } from '../config.ts';
import { connect } from '../db/index.ts';
import { FieldCrypto } from '../crypto/field-crypto.ts';
import { rotateKeys } from '../services/key-rotation.ts';

const config = loadConfig();
const db = await connect(config.DATABASE_URL, config.DATABASE_SSL);
const crypto = new FieldCrypto(config.dataKeys, config.DATA_ACTIVE_KEY_ID, config.blindIndexKey);
const r = await rotateKeys(db, crypto, (m) => console.log(m));
console.log(`rotated ${r.rotated} values; ${r.remaining} still under other keys`);
await db.close();
process.exit(r.remaining === 0 ? 0 : 1);
