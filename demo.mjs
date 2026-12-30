// The same app with a scripted agent instead of Claude: no account, no tokens, its own data folder
import fs from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
process.env.CLAUDE_BIN = path.join(here, 'fake-claude.mjs');
process.env.FAKE_PACE ??= '900';
process.env.OFFICE_DATA ??= path.join(here, '.demo');
fs.mkdirSync(process.env.OFFICE_DATA, { recursive: true });
await import('./serve.mjs');
