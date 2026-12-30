// Everything that differs between Windows, macOS and Linux
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const WIN = process.platform === 'win32';
export const CLAUDE = process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin', WIN ? 'claude.exe' : 'claude');

// A .mjs instead of a binary is the scripted stand-in from fake-claude.mjs. On POSIX every agent leads its own process group
export const launch = (bin, args, options) => {
  const o = { ...options, windowsHide: true, detached: !WIN };
  return bin.endsWith('.mjs') ? spawn(process.execPath, [bin, ...args], o) : spawn(bin, args, o);
};

// Together with their MCP servers
export const killTree = pids =>
  WIN
    ? spawn('taskkill', [...pids.flatMap(p => ['/pid', String(p)]), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    : spawn('kill', ['-TERM', '--', ...pids.map(p => '-' + p)], { stdio: 'ignore' });

const detached = (cmd, args, options) =>
  spawn(cmd, args, { detached: true, stdio: 'ignore', ...options })
    .on('error', () => {})
    .unref();
export const openPath = target =>
  WIN
    ? detached('explorer.exe', [`"${target}"`], { windowsVerbatimArguments: true }) // own quotes: explorer splits a path at a comma
    : detached(process.platform === 'darwin' ? 'open' : 'xdg-open', [target]);
export const openUrl = url => {
  if (process.env.NO_OPEN) return;
  if (WIN) detached('rundll32', ['url.dll,FileProtocolHandler', url]);
  else openPath(url);
};
