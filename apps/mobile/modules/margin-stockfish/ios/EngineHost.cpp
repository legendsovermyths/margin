#include "EngineHost.hpp"

#include <pthread.h>

#include <array>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <iostream>
#include <iterator>
#include <memory>
#include <mutex>
#include <streambuf>
#include <thread>
#include <utility>

#include "stockfish/src/attacks.h"
#include "stockfish/src/misc.h"
#include "stockfish/src/position.h"
#include "stockfish/src/thread_native.h"
#include "stockfish/src/tune.h"
#include "stockfish/src/uci.h"

#ifndef MARGIN_THREAD_CONTEXT
    #error "MarginStockfish must be compiled with -DMARGIN_THREAD_CONTEXT (see the podspec)"
#endif

namespace Stockfish {
// Set on each instance's UCI thread; inherited by every thread Stockfish
// creates (patched thread_native.h). Identifies the instance a thread serves.
thread_local void* margin_thread_context = nullptr;
}  // namespace Stockfish

namespace margin {
namespace {

using Clock = std::chrono::steady_clock;

constexpr auto   kBatchInterval   = std::chrono::milliseconds(40);
constexpr size_t kEngineStackSize = 8 * 1024 * 1024;  // same as Stockfish's own threads

bool is_urgent(const std::string& line) {
    return line == "readyok" || line == "uciok" || line.rfind("bestmove", 0) == 0;
}

std::mutex    gCallbackMutex;
LinesCallback gCallback;

// Collects lines from any thread and hands them to the callback in batches:
// at most one batch per kBatchInterval, but immediately when an urgent line
// (bestmove/readyok/uciok) arrives. A single delivery thread keeps order.
class OutputBatcher {
   public:
    explicit OutputBatcher(int id) :
        id_(id) {}

    void start() {
        std::lock_guard<std::mutex> lk(m_);
        stopping_ = false;
        thread_   = std::thread([this] { run(); });
    }

    // Delivers everything still pending, then joins the delivery thread.
    void stop() {
        {
            std::lock_guard<std::mutex> lk(m_);
            stopping_ = true;
        }
        cv_.notify_all();
        if (thread_.joinable())
            thread_.join();
    }

    void push(std::string line) {
        const bool urgent = is_urgent(line);
        bool       wake;
        {
            std::lock_guard<std::mutex> lk(m_);
            wake = pending_.empty() || urgent;
            if (pending_.empty())
                firstAt_ = Clock::now();
            pending_.push_back(std::move(line));
            urgent_ = urgent_ || urgent;
        }
        if (wake)
            cv_.notify_all();
    }

   private:
    void run() {
        std::unique_lock<std::mutex> lk(m_);
        for (;;)
        {
            cv_.wait(lk, [&] { return stopping_ || !pending_.empty(); });
            if (pending_.empty())
                break;
            cv_.wait_until(lk, firstAt_ + kBatchInterval, [&] { return urgent_ || stopping_; });
            std::vector<std::string> batch(std::make_move_iterator(pending_.begin()),
                                           std::make_move_iterator(pending_.end()));
            pending_.clear();
            urgent_ = false;
            lk.unlock();
            deliver(std::move(batch));
            lk.lock();
        }
    }

    void deliver(std::vector<std::string>&& batch) {
        LinesCallback cb;
        {
            std::lock_guard<std::mutex> lk(gCallbackMutex);
            cb = gCallback;
        }
        if (cb)
            cb(id_, std::move(batch));
    }

    const int               id_;
    std::mutex              m_;
    std::condition_variable cv_;
    std::deque<std::string> pending_;
    Clock::time_point       firstAt_{};
    bool                    urgent_   = false;
    bool                    stopping_ = false;
    std::thread             thread_;
};

// Per-instance command queue, read by that instance's UCI loop via getline().
class InputBuf: public std::streambuf {
   public:
    void push_line(std::string line) {
        line.push_back('\n');
        {
            std::lock_guard<std::mutex> lk(m_);
            queue_.push_back(std::move(line));
        }
        cv_.notify_one();
    }

    // Only called while no thread is reading.
    void reset() {
        std::lock_guard<std::mutex> lk(m_);
        queue_.clear();
        current_.clear();
        setg(nullptr, nullptr, nullptr);
    }

   protected:
    int_type underflow() override {
        if (gptr() && gptr() < egptr())
            return traits_type::to_int_type(*gptr());
        std::unique_lock<std::mutex> lk(m_);
        cv_.wait(lk, [&] { return !queue_.empty(); });
        current_ = std::move(queue_.front());
        queue_.pop_front();
        char* b = current_.data();
        setg(b, b, b + current_.size());
        return traits_type::to_int_type(*gptr());
    }

   private:
    std::mutex              m_;
    std::condition_variable cv_;
    std::deque<std::string> queue_;
    std::string             current_;
};

// Splits one byte stream (an instance's stdout or stderr) into lines.
class LineAssembler {
   public:
    explicit LineAssembler(OutputBatcher& sink) :
        sink_(sink) {}

    void write(const char* s, std::streamsize n) {
        std::lock_guard<std::mutex> lk(m_);
        for (std::streamsize i = 0; i < n; ++i)
        {
            const char c = s[i];
            if (c == '\n')
                emit();
            else if (c != '\r')
                line_.push_back(c);
        }
    }

    void flush_partial() {
        std::lock_guard<std::mutex> lk(m_);
        if (!line_.empty())
            emit();
    }

   private:
    void emit() {
        sink_.push(std::move(line_));
        line_.clear();
    }

    OutputBatcher& sink_;
    std::mutex     m_;
    std::string    line_;
};

struct Instance {
    explicit Instance(int i) :
        id(i),
        batcher(i),
        out(batcher),
        err(batcher) {}

    const int     id;
    std::mutex    lifecycle;
    OutputBatcher batcher;
    InputBuf      inbuf;
    std::istream  in{&inbuf};
    LineAssembler out;
    LineAssembler err;

    pthread_t         thread{};
    bool              threadValid = false;
    std::atomic<bool> running{false};

    std::mutex              readyMutex;
    std::condition_variable readyCv;
    bool                    ready = false;

    std::string binaryPath;
    char*       argv[2] = {nullptr, nullptr};
};

// Instances are created on first use and intentionally never destroyed, so
// that pointers held in thread-locals and by streams stay valid.
std::mutex                              gInstancesMutex;
std::array<Instance*, kMaxInstances>    gInstances{};

Instance* instance_for(int id, bool create) {
    if (id < 0 || id >= kMaxInstances)
        return nullptr;
    std::lock_guard<std::mutex> lk(gInstancesMutex);
    if (!gInstances[id] && create)
        gInstances[id] = new Instance(id);
    return gInstances[id];
}

Instance* current_instance() { return static_cast<Instance*>(Stockfish::margin_thread_context); }

// Installed as std::cout's / std::cerr's buffer while any instance runs.
// Unbuffered: every write is routed to the instance that owns the calling
// thread. Writes from threads that belong to no instance go to instance 0.
class RoutingBuf: public std::streambuf {
   public:
    explicit RoutingBuf(bool isErr) :
        isErr_(isErr) {}

   protected:
    int_type overflow(int_type c) override {
        if (!traits_type::eq_int_type(c, traits_type::eof()))
        {
            const char ch = traits_type::to_char_type(c);
            route(&ch, 1);
        }
        return traits_type::not_eof(c);
    }

    std::streamsize xsputn(const char* s, std::streamsize n) override {
        route(s, n);
        return n;
    }

   private:
    void route(const char* s, std::streamsize n) {
        Instance* inst = current_instance();
        if (!inst)
            inst = instance_for(0, true);
        (isErr_ ? inst->err : inst->out).write(s, n);
    }

    const bool isErr_;
};

std::mutex      gStdioMutex;
int             gActive = 0;
RoutingBuf      gOutBuf(false);
RoutingBuf      gErrBuf(true);
std::streambuf* gSavedOut = nullptr;
std::streambuf* gSavedErr = nullptr;

void acquire_stdio() {
    std::lock_guard<std::mutex> lk(gStdioMutex);
    if (gActive++ == 0)
    {
        gSavedOut = std::cout.rdbuf(&gOutBuf);
        gSavedErr = std::cerr.rdbuf(&gErrBuf);
    }
}

void release_stdio() {
    std::lock_guard<std::mutex> lk(gStdioMutex);
    if (--gActive == 0)
    {
        std::cout.rdbuf(gSavedOut);
        std::cerr.rdbuf(gSavedErr);
    }
}

// Engine construction touches a few process-wide statics (option insertion
// order, Tune's options pointer); construct one instance at a time.
std::mutex gConstructMutex;

void signal_ready(Instance& inst) {
    {
        std::lock_guard<std::mutex> lk(inst.readyMutex);
        inst.ready = true;
    }
    inst.readyCv.notify_all();
}

// Mirrors Stockfish's main() (src/main.cpp, which is not compiled).
void* engine_main(void* arg) {
    Instance& inst                     = *static_cast<Instance*>(arg);
    Stockfish::margin_thread_context   = &inst;

    std::cout << Stockfish::engine_info() << std::endl;

    static std::once_flag initOnce;
    std::call_once(initOnce, [] {
        Stockfish::Attacks::init();
        Stockfish::Position::init();
    });

    {
        std::unique_ptr<Stockfish::UCIEngine> uci;
        {
            std::lock_guard<std::mutex> lk(gConstructMutex);
            auto cli = Stockfish::CommandLine(1, inst.argv);
            uci      = std::make_unique<Stockfish::UCIEngine>(std::move(cli));
            Stockfish::Tune::init(uci->engine_options());
        }
        signal_ready(inst);
        uci->loop();
    }  // ~UCIEngine joins this instance's search threads

    inst.running = false;
    signal_ready(inst);  // in case the loop ended before anyone waited
    return nullptr;
}

// Caller holds inst.lifecycle.
void join_and_cleanup(Instance& inst) {
    if (!inst.threadValid)
        return;
    pthread_join(inst.thread, nullptr);
    inst.threadValid = false;
    inst.out.flush_partial();
    inst.err.flush_partial();
    inst.batcher.stop();
    release_stdio();
}

}  // namespace

void engine_set_output(LinesCallback cb) {
    std::lock_guard<std::mutex> lk(gCallbackMutex);
    gCallback = std::move(cb);
}

bool engine_running(int id) {
    Instance* inst = instance_for(id, false);
    return inst && inst->running;
}

bool engine_start(int id, const std::string& binaryPath) {
    Instance* instp = instance_for(id, true);
    if (!instp)
        return false;
    Instance&                   inst = *instp;
    std::lock_guard<std::mutex> lk(inst.lifecycle);
    if (inst.running)
        return true;
    join_and_cleanup(inst);  // the loop may have ended on its own after a 'quit' command

    inst.inbuf.reset();
    inst.in.clear();
    inst.binaryPath = binaryPath.empty() ? std::string("stockfish") : binaryPath;
    inst.argv[0]    = inst.binaryPath.data();
    inst.argv[1]    = nullptr;

    acquire_stdio();
    inst.batcher.start();
    {
        std::lock_guard<std::mutex> rl(inst.readyMutex);
        inst.ready = false;
    }
    inst.running = true;

    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setstacksize(&attr, kEngineStackSize);
    const int rc = pthread_create(&inst.thread, &attr, engine_main, &inst);
    pthread_attr_destroy(&attr);
    if (rc != 0)
    {
        inst.running = false;
        inst.batcher.stop();
        release_stdio();
        return false;
    }
    inst.threadValid = true;

    std::unique_lock<std::mutex> rl(inst.readyMutex);
    inst.readyCv.wait(rl, [&] { return inst.ready; });
    return true;
}

bool engine_send(int id, const std::string& command) {
    Instance* inst = instance_for(id, false);
    if (!inst || !inst->running)
        return false;
    size_t start = 0;
    while (start <= command.size())
    {
        size_t end = command.find_first_of("\r\n", start);
        if (end == std::string::npos)
            end = command.size();
        if (end > start || command.empty())
            inst->inbuf.push_line(command.substr(start, end - start));
        start = end + 1;
    }
    return true;
}

void engine_quit(int id) {
    Instance* inst = instance_for(id, false);
    if (!inst)
        return;
    std::lock_guard<std::mutex> lk(inst->lifecycle);
    if (!inst->threadValid)
        return;
    if (inst->running)
        inst->inbuf.push_line("quit");
    join_and_cleanup(*inst);
}

}  // namespace margin

namespace Stockfish {
// Declared in the patched uci.cpp: the command stream of the calling instance.
std::istream& margin_uci_input() {
    margin::Instance* inst = margin::current_instance();
    return inst ? inst->in : std::cin;
}
}  // namespace Stockfish
