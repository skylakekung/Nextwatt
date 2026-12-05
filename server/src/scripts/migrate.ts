import { loadConfig } from '../config.ts';
import { connect } from '../db/index.ts';
import { migrate } from '../db/migrate.ts';

const config = loadConfig();
const db = await connect(config.DATABASE_URL, config.DATABASE_SSL);
const applied = await migrate(db, (m) => console.log(m));
console.log(applied.length ? `done (${applied.length} applied)` : 'database is up to date');
await db.close();
