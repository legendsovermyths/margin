import { NativeModule, requireNativeModule } from 'expo';

export type ThermalState = 'nominal' | 'fair' | 'serious' | 'critical';

export interface DeviceInfo {
  /** Physical performance cores (sysctl hw.perflevel0.physicalcpu). */
  performanceCores: number;
  /** All cores visible to the process (ProcessInfo.processorCount). */
  totalCores: number;
  /** Physical RAM in MiB. */
  memoryMb: number;
}

export interface Subscription {
  remove(): void;
}

/** One in-process UCI engine. Instances are independent (own options, Hash, Threads) and share the NNUE net. */
export interface UciEngine {
  readonly instance: number;
  /** Boots the engine thread (loads the net). Idempotent. */
  start(): Promise<void>;
  /** Queues one UCI command line. Throws if the engine is not running. */
  send(command: string): void;
  /** Sends `quit`, joins the engine and flushes its output. start() may be called again afterwards. */
  quit(): Promise<void>;
  /**
   * This engine's output, one string per line, in order. Batches are flushed at
   * most every ~40 ms, and immediately after `bestmove`, `readyok` and `uciok`.
   * stdout and stderr are merged (the `bench` summary goes to stderr).
   */
  addOutputListener(cb: (lines: string[]) => void): Subscription;
}

type MarginStockfishEvents = {
  onOutput: (event: { instance: number; lines: string[] }) => void;
  onThermalStateChange: (event: { state: ThermalState }) => void;
};

declare class MarginStockfishNative extends NativeModule<MarginStockfishEvents> {
  maxInstances: number;
  start(instance: number): Promise<void>;
  send(command: string, instance: number): void;
  quit(instance: number): Promise<void>;
  deviceInfo(): DeviceInfo;
  memoryUsageMb(): number;
  thermalState(): ThermalState;
}

const native = requireNativeModule<MarginStockfishNative>('MarginStockfish');

/** Number of engine instances that can run at once (ids 0 ..< maxInstances). */
export const maxInstances: number = native.maxInstances;

const engines = new Map<number, UciEngine>();

/** Handle for engine instance `instance` (default 0, the engine behind the top-level functions). */
export function engine(instance = 0): UciEngine {
  if (!Number.isInteger(instance) || instance < 0 || instance >= maxInstances) {
    throw new RangeError(`Stockfish instance must be an integer in 0..${maxInstances - 1}`);
  }
  let e = engines.get(instance);
  if (!e) {
    e = {
      instance,
      start: () => native.start(instance),
      send: (command) => native.send(command, instance),
      quit: () => native.quit(instance),
      addOutputListener: (cb) => {
        const sub = native.addListener('onOutput', (event) => {
          if (event.instance === instance) cb(event.lines);
        });
        return { remove: () => sub.remove() };
      },
    };
    engines.set(instance, e);
  }
  return e;
}

const main = engine(0);

/** Boots the engine thread (loads the embedded NNUE net). Idempotent. */
export function start(): Promise<void> {
  return main.start();
}

/** Queues one UCI command line. Throws if the engine is not running. */
export function send(command: string): void {
  main.send(command);
}

/** Sends `quit`, joins the engine and flushes its output. start() can boot it again afterwards. */
export function quit(): Promise<void> {
  return main.quit();
}

/**
 * Engine output, one string per line, in order. Batches are flushed at most
 * every ~40 ms, and immediately after `bestmove`, `readyok` and `uciok`.
 * stdout and stderr are merged (the `bench` summary goes to stderr).
 */
export function addOutputListener(cb: (lines: string[]) => void): Subscription {
  return main.addOutputListener(cb);
}

export function deviceInfo(): DeviceInfo {
  return native.deviceInfo();
}

/** Current memory footprint of the app process (phys_footprint), in MiB. */
export function memoryUsageMb(): number {
  return native.memoryUsageMb();
}

export function thermalState(): ThermalState {
  return native.thermalState();
}

export function addThermalListener(cb: (state: ThermalState) => void): Subscription {
  const sub = native.addListener('onThermalStateChange', (event) => cb(event.state));
  return { remove: () => sub.remove() };
}

const MarginStockfish = {
  start,
  send,
  quit,
  addOutputListener,
  deviceInfo,
  memoryUsageMb,
  thermalState,
  addThermalListener,
  engine,
  maxInstances,
};

export default MarginStockfish;
