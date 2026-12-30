import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createApiRouter } from './server/api';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

export function createProductionServer() {
  const app = express();
  app.use('/api', createApiRouter());

  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectRun) {
  const app = createProductionServer();
  app.listen(PORT, HOST, () => {
    console.log(`Portfolio server with Automatic Resume Sync running on http://${HOST}:${PORT}`);
  });
}
