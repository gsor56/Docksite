import dotenv from 'dotenv';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const dataDirectory = resolve(
  process.env.ADMIN_LOCAL_DATA_DIR ||
    join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'Docksite', 'Admin'),
);

export function loadLocalEnvironment() {
  dotenv.config({ path: join(dataDirectory, '.env'), quiet: true });
}
