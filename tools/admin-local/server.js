import { createLocalAdminApp } from './app.js';
import { createAdminClient } from './client.js';
import { loadLocalEnvironment } from './config.js';
import { openOperators } from './operators.js';

loadLocalEnvironment();
const port = Number(process.env.ADMIN_LOCAL_PORT || 4700);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error('Invalid ADMIN_LOCAL_PORT.');
const api = createAdminClient();
const operators = openOperators();
const server = createLocalAdminApp({ operators, api, port }).listen(port, '127.0.0.1', () => {
  console.log('Docksite admin panel is listening at http://127.0.0.1:' + port);
});
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => server.close(() => operators.close()));
