// Hosts Stockfish's UCI loop in-process. Pure C++ (no Objective-C), so that
// Stockfish headers never meet Apple macros such as AssertMacros' verify().
//
// Several independent engine instances can run at once. Each has its own UCI
// loop thread, command queue, Stockfish Engine (threads, TT, options) and
// output stream; the immutable NNUE net is shared between them.
#pragma once

#include <functional>
#include <string>
#include <vector>

namespace margin {

constexpr int kMaxInstances = 32;

// Receives batches of complete output lines of one instance, in order, on a
// private per-instance thread.
using LinesCallback = std::function<void(int instance, std::vector<std::string>&& lines)>;

void engine_set_output(LinesCallback cb);

// Boots the instance's engine thread and returns once its UCI loop is about to
// read commands. No-op if already running. `binaryPath` becomes argv[0]
// (Stockfish only uses it to resolve relative EvalFile paths).
// Returns false for an invalid instance id or if the thread can't be created.
bool engine_start(int instance, const std::string& binaryPath);

// Queues one command line (embedded newlines split it into several).
// Returns false if the instance is not running.
bool engine_send(int instance, const std::string& command);

// Sends `quit`, joins the instance's thread and delivers all of its remaining
// output. No-op if the instance was never started.
void engine_quit(int instance);

bool engine_running(int instance);

}  // namespace margin
