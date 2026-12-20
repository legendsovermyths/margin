# margin-stockfish

Stockfish 19 running **in-process** as a UCI engine for Margin on iOS. iOS cannot
spawn processes, so the official Stockfish source is compiled into the app and its
UCI loop runs on a dedicated thread, fed from an in-memory command queue. The JS
side gets a raw UCI transport (lines in, lines out), so Margin's existing UCI
parsing and analysis jobs run on top of it unchanged.

- Engine: official Stockfish **19** (tag `sf_19`, commit
  `edb0d9db6731067ec50ce619ff372b463bc4dd5d`), GPLv3, plus four small
  macro-guarded patches (below).
- Net: the default NNUE net `nn-1a298aa575a0.nnue` (EvalFileDefaultName in
  `src/evaluate.h`), embedded at build time with incbin, exactly like the
  official build.
- Platforms: iOS 26+ (arm64 devices, arm64 and x86_64 simulators). No Android
  implementation yet; `requireNativeModule('MarginStockfish')` throws there.

## Files

| Path | What it is |
|---|---|
| `index.ts` | Typed JS/TS API (below). |
| `expo-module.config.json`, `package.json` | Expo local-module metadata (autolinked from `modules/`). |
| `ios/MarginStockfish.podspec` | Builds the Stockfish sources + bridge as a static pod, with the official `apple-silicon` flags. |
| `ios/MarginStockfishModule.swift` | Expo Modules API definition (functions, events, thermal state, device info). |
| `ios/MSFEngine.{h,mm}` | Objective-C++ bridge between Swift and the C++ host. |
| `ios/EngineHost.{hpp,cpp}` | C++ host: engine threads, command queues, stdout/stderr capture, output batching. Replaces Stockfish's `main()`. |
| `ios/stockfish/src/` | Full Stockfish 19 source (with `main.cpp`, `Makefile`, `universal/` kept for completeness, excluded from the build). |
| `ios/stockfish/nets/nn-1a298aa575a0.nnue` | Default NNUE net (98,511,183 bytes, SHA-256 `1a298aa575a085434d29027978dc36867fe9c5bcea9376654b7a8eba1e52dfc2`). |
| `ios/stockfish/{Copying.txt,AUTHORS,README.md}` | Stockfish licence (GPLv3), authors, upstream readme. |
| `patches/stockfish-sf_19-margin.patch` | Every change made to the upstream source (applies with `patch -p1` inside `ios/stockfish`). |
| `scripts/ensure-net.sh` | Verifies the net's SHA-256 and downloads it if missing/invalid. Runs as a build phase. |
| `scripts/vendor-stockfish.sh` | Re-creates `ios/stockfish/` from an upstream tag + the patch + the net. |

## API

```ts
import * as Stockfish from '../modules/margin-stockfish';

await Stockfish.start();                     // boots the engine thread once; idempotent
const sub = Stockfish.addOutputListener((lines) => { /* UCI output lines, in order */ });
Stockfish.send('uci');                       // one UCI command line
Stockfish.send('setoption name Threads value 1');
Stockfish.send('position fen ...');
Stockfish.send('go nodes 1000000');
Stockfish.send('stop');
await Stockfish.quit();                      // clean shutdown; start() can boot it again

Stockfish.deviceInfo();    // { performanceCores, totalCores, memoryMb }
Stockfish.thermalState();  // 'nominal' | 'fair' | 'serious' | 'critical'
Stockfish.addThermalListener((state) => { ... });
Stockfish.memoryUsageMb(); // process phys_footprint (MiB), to size the engine pool
```

- `send()` throws if the engine isn't running. `start()`/`quit()` run off the JS
  thread (start loads the net: 0.1–0.4 s on the simulator; quit joins all search
  threads: ~10 ms).
- Output is batched: one batch at most every 40 ms after the first pending line,
  and immediately after `bestmove`, `readyok` and `uciok`. Order is preserved and
  nothing is dropped (verified, see Validation). stdout and stderr are merged
  into one ordered stream, like a terminal (Stockfish prints the `bench` summary
  to stderr).
- `deviceInfo().performanceCores` comes from `sysctl hw.perflevel0.physicalcpu`.
  The other fields come from `ProcessInfo`.

### Several engines at once

`Stockfish.engine(id)` (0 ≤ id < `Stockfish.maxInstances` = 32) returns an
independent UCI engine with the same `start/send/quit/addOutputListener` API. The
top-level functions are `engine(0)`. This mirrors the desktop's N single-threaded
engine processes:

```ts
const pool = [0, 1, 2, 3].map((i) => Stockfish.engine(i));
await Promise.all(pool.map((e) => e.start()));
pool[2].addOutputListener((lines) => ...);   // only instance 2's output
pool[2].send('go nodes 1000000');
```

Each instance has its own UCI loop thread, command queue, output stream, options,
transposition table, search threads and histories. The immutable NNUE net is shared,
so each extra instance costs ~60 MB at `Hash 32` (its TT plus histories and caches)
instead of ~160 MB with a private net copy. Measured footprints: 390 MB with 4
instances, 865 MB with 12, ~55 MB after quitting all of them. The
multithreaded search (`Threads` > 1) is non-deterministic, so running N
single-threaded instances is the only way to get throughput *and* results identical
to the desktop.

How the host makes this work despite Stockfish's process-global I/O:

- **`std::cout`/`std::cerr`** are process-wide. While any instance runs, both
  point at a routing streambuf. Every write goes to the instance that owns the
  writing thread, identified by a thread-local context. That context is set on
  the instance's UCI thread and inherited by every thread Stockfish creates
  (patch 2). `sync_cout`'s global mutex still serialises lines, which only
  costs contention.
- **`std::cin`**: each instance's `UCIEngine::loop()` reads its own `std::istream`
  (patch 3). The real `std::cin` is never touched.
- **Static tables** (attacks, magics, zobrist keys, cuckoo) are initialised once and
  read-only afterwards. Engine construction (which bumps a static option counter and
  sets `Tune`'s options pointer) is serialised by the host.
- **Syzygy tablebases** are process-global in Stockfish (upstream: "TODO: does not
  work with multiple instances"). Patch 4 makes `ucinewgame` leave them alone while
  no `SyzygyPath` is set. **Don't set `SyzygyPath` while more than one instance
  runs.**
- `Debug Log File` (swaps `std::cin`/`std::cout` globally) must not be used.

## Build

Nothing to do beyond a normal development build: the module is autolinked from
`modules/`.

```sh
npx expo prebuild --platform ios
npx expo run:ios                           # Debug
npx expo run:ios --configuration Release   # for performance measurements
```

Requirements: iOS deployment target 26.0 (`expo-build-properties` →
`ios.deploymentTarget: "26.0"`), Xcode 26, CocoaPods 1.17.

### Compiler settings (`ios/MarginStockfish.podspec`)

They mirror `make build ARCH=apple-silicon COMP=clang` from Stockfish's Makefile:

| Makefile (apple-silicon) | Pod |
|---|---|
| `-std=c++17` | `c++17` in the podspec, but React Native's `post_install` forces **C++20** on every pod (fine: C++17+). |
| `-O3 -funroll-loops`, `-DNDEBUG`, `-fno-exceptions` | Same. Applied in Debug builds too, so Debug analysis speed and results match Release. |
| `-DIS_64BIT -DUSE_POPCNT -DUSE_NEON=8 -march=armv8.2-a+dotprod -DUSE_NEON_DOTPROD -DARCH=apple-silicon` | Same for `arch=arm64` (device and Apple-silicon simulator). x86_64 simulator slice: portable `IS_64BIT` build, `ARCH=general-64`. |
| `-Xclang -mllvm -Xclang -inline-threshold=500` | Same. |
| `-flto=full` | Not used (would have to be enabled for the whole app link). Results are unaffected; speed impact not measured. |
| `-mdynamic-no-pic` | Not applicable (executables only). |
| — | `-DMARGIN_NO_SHM -DMARGIN_THREAD_CONTEXT` enable the iOS patches. |

Arch-specific values go through `MSF_ARCH_*` variables, because CocoaPods does not
merge its own generated settings into `[arch=…]`-conditional keys.

`main.cpp` and `universal/` are excluded; `EngineHost.cpp` reproduces `main()`
(`engine_info`, `Attacks::init`, `Position::init`, `UCIEngine`, `Tune::init`,
`loop()`).

### How the net is embedded

`nnue/network.cpp` does `INCBIN(EmbeddedNNUE, "nn-1a298aa575a0.nnue")`, which
emits an `.incbin` assembler directive. Clang's integrated assembler resolves
that file through the `-I` search paths, so the podspec adds `stockfish/nets` to
`HEADER_SEARCH_PATHS`. The net ends up in the binary's `__DATA_CONST,__const`.

The net is meant to be committed with the module, so builds are reproducible
offline. At 98.5 MB it is under GitHub's 100 MB per-file limit but above its 50 MB
warning; Git LFS works too. A `before_compile` script phase (`scripts/ensure-net.sh`)
checks the file's SHA-256 against its name and downloads it from
`tests.stockfishchess.org` (fallback: `official-stockfish/networks`) only if it is
missing or invalid, e.g. an un-pulled LFS pointer. This is a script phase and not
`prepare_command`, because CocoaPods never runs `prepare_command` for local
`:path` pods. Clang does not track `.incbin` inputs as dependencies: after
replacing the net, clean the build.

## Patches to Stockfish (`patches/stockfish-sf_19-margin.patch`)

All are guarded by macros, so without them the source is byte-for-byte upstream
behaviour.

1. **`shm.h` (`MARGIN_NO_SHM`)**: disable the cross-process shared-memory net
   backend (Unix sockets, `/tmp`, `memfd`), which an iOS app cannot use. Stockfish
   falls back to a local allocation, and the fallback is shared between in-process
   instances by content hash (what shm achieves across processes). The only
   visible difference is the line `info string Network replica 1: Local memory.
   Shared memory not supported by the OS. Local allocation fallback.`, where the
   desktop prints `Shared memory.`
2. **`thread_native.h` (`MARGIN_THREAD_CONTEXT`)**: every thread Stockfish creates
   inherits its creator's thread-local `margin_thread_context`.
3. **`uci.cpp` (`MARGIN_THREAD_CONTEXT`)**: `UCIEngine::loop()` reads
   `margin_uci_input()` (the calling instance's command stream) instead of
   `std::cin`.
4. **`syzygy/tbprobe.cpp` (`MARGIN_THREAD_CONTEXT`)**: `Tablebases::init` (called
   on every `ucinewgame`) is serialised, and is a no-op while no tablebases are
   configured. Otherwise it writes process globals that other instances read.

`std::exit()` calls on fatal errors (allocation failure, invalid options) still
terminate the app, as they would terminate the desktop engine process.

## Validation (Xcode 26.0, iOS 26.0 simulator on an Apple M-series Mac, Release build)

The parity harness lives in the scratch app (`mobile-spike/sf/sfapp/parity/`). The
desktop side (`desktop.mjs`) drives `/opt/homebrew/bin/stockfish` (Homebrew
Stockfish 19, clang 21). The app runs the same command sequence (`parity/suite.js`)
through this module, built with Xcode 26.0's clang 17. Results:

- `bench` (default parameters): **2497913 nodes** on both. Also 2497913 for each
  of 4 instances benching concurrently, and after `quit()`+`start()`.
- 11 positions (openings, tactical middlegames, mate in 2, KQK mate, rook and pawn
  endgames, a promotion) with Margin's review settings: `Threads 1`, `Hash 32`,
  `UCI_ShowWDL true`, `MultiPV 3`, then `ucinewgame` + `isready` before each
  position, and `go nodes 1000000`. **Identical bestmove/ponder, and identical
  depth, seldepth, score, WDL, nodes and PV for each multipv line.** In fact
  every `info` line of every search is identical once `time`/`nps`/`hashfull`
  are stripped.
- The same 11 positions on **4 instances running concurrently**: identical to the
  desktop on every instance (44/44).
- Output transport: a perft flood (374 lines, max batch 740 lines) is
  line-for-line identical to the desktop's, in order. No empty batches.
- `stop` during `go infinite`: `bestmove` reaches JS in < 5 ms (1 and 12 threads).
- `quit()` → `start()`: works, including `quit()` during a running search (~2 ms)
  and quitting one instance while another searches. `send()` after `quit()` throws.
- Thermal state is read (`nominal`), but changes could not be triggered on the
  simulator.

## Licence

Stockfish is free software under the **GNU General Public License v3** (see
`ios/stockfish/Copying.txt`; authors in `ios/stockfish/AUTHORS`). The complete
corresponding source (Stockfish 19 + Margin's patches) is included in this folder.
The bridge code in this module is distributed under the same terms
(GPL-3.0-or-later, matching Margin's licence). Any app shipping this module must
comply with the GPLv3: provide the complete source of the app, including this
module, under GPLv3. `ios/stockfish/src/incbin/` is under the Unlicense (see its
`UNLICENCE`). The NNUE net is distributed by the Stockfish project together with
the engine.
