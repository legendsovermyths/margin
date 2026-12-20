import { execFile } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { join } from 'node:path';
import { UciProcess, type EngineId } from './process';

export const COMMON_PATHS = [
  '/opt/homebrew/bin/stockfish',
  '/usr/local/bin/stockfish',
  '/opt/local/bin/stockfish',
  '/usr/bin/stockfish',
  '/usr/games/stockfish',
];

async function isExecutable(p: string): Promise<boolean> {
  try {
    await access(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function whichStockfish(): Promise<string | undefined> {
  // GUI apps on macOS start with a minimal PATH; include the Homebrew prefixes explicitly.
  const PATH = ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH ?? ''].join(':');
  return new Promise((resolve) => {
    execFile('/usr/bin/which', ['stockfish'], { env: { ...process.env, PATH }, timeout: 2000 }, (err, stdout) => {
      resolve(err ? undefined : stdout.trim() || undefined);
    });
  });
}

/** The Stockfish shipped inside the packaged app (see scripts/package.sh), if any. */
function bundledEngine(): string | undefined {
  return process.resourcesPath ? join(process.resourcesPath, 'engine', 'stockfish') : undefined;
}

/** Candidate engine paths, most preferred first, de-duplicated. A path the user chose wins over the bundled engine. */
export async function findCandidates(configured?: string): Promise<string[]> {
  const list = [configured, bundledEngine(), ...COMMON_PATHS, await whichStockfish()].filter((p): p is string => !!p);
  const out: string[] = [];
  for (const p of list) if (!out.includes(p) && (await isExecutable(p))) out.push(p);
  return out;
}

/** Start the binary and complete a UCI handshake. Throws with a readable message on failure. */
export async function validateEngine(path: string): Promise<EngineId> {
  if (!(await isExecutable(path))) throw new Error(`Not an executable file: ${path}`);
  const p = new UciProcess(path);
  try {
    const id = await p.start(5000);
    if (!/stockfish/i.test(id.name)) {
      // Other UCI engines work, but classification thresholds are tuned for Stockfish.
      console.warn(`[engine] ${path} identifies as "${id.name}", not Stockfish`);
    }
    return id;
  } catch (e) {
    throw new Error(`${path} did not respond as a UCI engine: ${(e as Error).message}`);
  } finally {
    p.quit();
  }
}
