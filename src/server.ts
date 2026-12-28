import { pool } from './db.ts';
import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 7110);
createApp(pool).listen(port, () => console.log(`Shop on http://localhost:${port}`));
