#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Receives a batch of complete output lines (without trailing newline) of one
/// engine instance, in order. Called on that instance's private flusher thread.
typedef void (^MSFOutputHandler)(NSInteger instance, NSArray<NSString *> *lines);

/// In-process Stockfish UCI engines. Instances (0 ..< maxInstances) are fully
/// independent UCI engines (own options, hash, threads) sharing the NNUE net.
@interface MSFEngine : NSObject

@property (class, nonatomic, readonly) MSFEngine *shared;
@property (class, nonatomic, readonly) NSInteger maxInstances;

/// May be replaced at any time.
@property (atomic, copy, nullable) MSFOutputHandler outputHandler;

- (BOOL)isRunning:(NSInteger)instance;

/// Boots the instance's engine thread and returns once its UCI loop reads
/// commands. No-op if already running. Blocking. NO for an invalid id.
- (BOOL)start:(NSInteger)instance;

/// Queues one UCI command line. Returns NO if the instance is not running.
- (BOOL)send:(NSString *)command toInstance:(NSInteger)instance;

/// Sends `quit`, joins the instance's thread and delivers its remaining output
/// before returning. No-op if not running. Blocking.
- (void)quit:(NSInteger)instance;

/// Process memory footprint (phys_footprint), in bytes.
+ (uint64_t)memoryFootprint;

@end

NS_ASSUME_NONNULL_END
