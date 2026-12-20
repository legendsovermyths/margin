import ExpoModulesCore
import Foundation

final class EngineNotRunningException: GenericException<Int>, @unchecked Sendable {
  override var reason: String {
    "Stockfish instance \(param) is not running; await start(\(param)) first"
  }
}

final class InvalidInstanceException: GenericException<Int>, @unchecked Sendable {
  override var reason: String {
    "Invalid Stockfish instance \(param); expected 0..<\(MSFEngine.maxInstances)"
  }
}

final class EngineStartException: GenericException<Int>, @unchecked Sendable {
  override var reason: String {
    "Could not start Stockfish instance \(param)"
  }
}

public final class MarginStockfishModule: Module {
  // start()/quit() block while the net loads or search threads join. One serial
  // queue per instance keeps calls for an instance ordered without letting one
  // instance's lifecycle block another's.
  private let lifecycleQueues: [DispatchQueue] = (0..<MSFEngine.maxInstances).map {
    DispatchQueue(label: "app.margin.stockfish.lifecycle.\($0)", qos: .userInitiated)
  }
  private var thermalObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("MarginStockfish")

    Constant("maxInstances") { MSFEngine.maxInstances }

    Events("onOutput", "onThermalStateChange")

    OnCreate {
      MSFEngine.shared.outputHandler = { [weak self] instance, lines in
        self?.sendEvent("onOutput", ["instance": instance, "lines": lines])
      }
      self.thermalObserver = NotificationCenter.default.addObserver(
        forName: ProcessInfo.thermalStateDidChangeNotification,
        object: nil,
        queue: nil
      ) { [weak self] _ in
        self?.sendEvent("onThermalStateChange", ["state": Self.thermalStateName()])
      }
    }

    OnDestroy {
      if let observer = self.thermalObserver {
        NotificationCenter.default.removeObserver(observer)
      }
      MSFEngine.shared.outputHandler = nil
      // A JS reload destroys the module; don't leave searches running behind it.
      DispatchQueue.concurrentPerform(iterations: self.lifecycleQueues.count) { i in
        self.lifecycleQueues[i].sync { MSFEngine.shared.quit(i) }
      }
    }

    AsyncFunction("start") { (instance: Int, promise: Promise) in
      guard let queue = self.queue(for: instance) else {
        promise.reject(InvalidInstanceException(instance))
        return
      }
      queue.async {
        if MSFEngine.shared.start(instance) {
          promise.resolve()
        } else {
          promise.reject(EngineStartException(instance))
        }
      }
    }

    Function("send") { (command: String, instance: Int) in
      if !MSFEngine.shared.send(command, toInstance: instance) {
        throw EngineNotRunningException(instance)
      }
    }

    AsyncFunction("quit") { (instance: Int, promise: Promise) in
      guard let queue = self.queue(for: instance) else {
        promise.reject(InvalidInstanceException(instance))
        return
      }
      queue.async {
        MSFEngine.shared.quit(instance)
        promise.resolve()
      }
    }

    Function("deviceInfo") { () -> [String: Int] in
      let info = ProcessInfo.processInfo
      let total = info.processorCount
      return [
        "performanceCores": Self.sysctlInt("hw.perflevel0.physicalcpu") ?? total,
        "totalCores": total,
        "memoryMb": Int(info.physicalMemory / (1024 * 1024)),
      ]
    }

    Function("memoryUsageMb") { () -> Double in
      Double(MSFEngine.memoryFootprint()) / (1024 * 1024)
    }

    Function("thermalState") {
      Self.thermalStateName()
    }
  }

  private func queue(for instance: Int) -> DispatchQueue? {
    lifecycleQueues.indices.contains(instance) ? lifecycleQueues[instance] : nil
  }

  private static func sysctlInt(_ name: String) -> Int? {
    var value: Int32 = 0
    var size = MemoryLayout<Int32>.size
    guard sysctlbyname(name, &value, &size, nil, 0) == 0, value > 0 else {
      return nil
    }
    return Int(value)
  }

  private static func thermalStateName() -> String {
    switch ProcessInfo.processInfo.thermalState {
    case .nominal: return "nominal"
    case .fair: return "fair"
    case .serious: return "serious"
    case .critical: return "critical"
    @unknown default: return "nominal"
    }
  }
}
