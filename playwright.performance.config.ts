import {defineConfig} from '@playwright/test';
import base from './playwright.config';

// The inherited web server refuses an existing listener and uses an isolated SQLite archive.
export default defineConfig(base, {
  testDir: './tests/performance',
  workers: 1,
});
