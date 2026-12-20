#import "MSFEngine.h"

#import <mach/mach.h>

#include <string>
#include <vector>

#include "EngineHost.hpp"

@implementation MSFEngine

+ (MSFEngine *)shared {
  static MSFEngine *instance;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    instance = [[MSFEngine alloc] init];
  });
  return instance;
}

+ (NSInteger)maxInstances {
  return margin::kMaxInstances;
}

- (instancetype)init {
  if ((self = [super init])) {
    // The singleton is never deallocated, so capturing self strongly is fine.
    MSFEngine *engine = self;
    margin::engine_set_output([engine](int instance, std::vector<std::string> &&lines) {
      @autoreleasepool {
        MSFOutputHandler handler = engine.outputHandler;
        if (!handler) {
          return;
        }
        NSMutableArray<NSString *> *out = [NSMutableArray arrayWithCapacity:lines.size()];
        for (const std::string &line : lines) {
          NSString *s = [[NSString alloc] initWithBytes:line.data()
                                                 length:line.size()
                                               encoding:NSUTF8StringEncoding];
          [out addObject:s ?: @""];
        }
        handler(instance, out);
      }
    });
  }
  return self;
}

- (BOOL)isRunning:(NSInteger)instance {
  return margin::engine_running((int)instance);
}

- (BOOL)start:(NSInteger)instance {
  NSString *path = NSBundle.mainBundle.executablePath ?: @"stockfish";
  return margin::engine_start((int)instance, std::string(path.UTF8String));
}

- (BOOL)send:(NSString *)command toInstance:(NSInteger)instance {
  const char *utf8 = command.UTF8String;
  return margin::engine_send((int)instance, std::string(utf8 ? utf8 : ""));
}

- (void)quit:(NSInteger)instance {
  margin::engine_quit((int)instance);
}

+ (uint64_t)memoryFootprint {
  task_vm_info_data_t info;
  mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
  if (task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&info, &count) != KERN_SUCCESS) {
    return 0;
  }
  return info.phys_footprint;
}

@end
