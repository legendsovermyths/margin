import CoreML
import ExpoModulesCore
import Foundation

final class HumanModelException: GenericException<String>, @unchecked Sendable {
  override var reason: String { "The human model failed: \(param)" }
}

public final class MarginHumanModule: Module {
  private static let batch = 8
  private static let tokens = 64 * 12
  private static let moves = 4352
  // One prediction at a time, off the JS thread.
  private let queue = DispatchQueue(label: "app.margin.human", qos: .userInitiated)
  private var model: MLModel?

  public func definition() -> ModuleDefinition {
    Name("MarginHuman")

    Constant("batch") { Self.batch }

    AsyncFunction("logits") { (tokens: Data, own: Data, opponent: Data) throws -> Data in
      try self.run(tokens, own, opponent)
    }.runOnQueue(queue)
  }

  private func load() throws -> MLModel {
    if let model { return model }
    guard
      let resources = Bundle(for: Self.self).url(forResource: "MarginHuman", withExtension: "bundle")
        ?? Bundle.main.url(forResource: "MarginHuman", withExtension: "bundle"),
      let url = Bundle(url: resources)?.url(forResource: "MaiaHuman", withExtension: "mlmodelc")
    else { throw HumanModelException("the model file is missing") }
    let config = MLModelConfiguration()
    // The CPU gives the same numbers on every device; the GPU and Neural Engine round differently.
    config.computeUnits = .cpuOnly
    let loaded = try MLModel(contentsOf: url, configuration: config)
    model = loaded
    return loaded
  }

  private func run(_ tokens: Data, _ own: Data, _ opponent: Data) throws -> Data {
    let f = MemoryLayout<Float>.size
    let n = own.count / f
    guard n > 0, own.count == n * f, opponent.count == own.count, tokens.count == n * Self.tokens * f else {
      throw HumanModelException("the input sizes don't match")
    }
    let model = try load()
    var out = Data(count: n * Self.moves * f)
    let x = try MLMultiArray(shape: [Self.batch as NSNumber, 64, 12], dataType: .float32)
    let a = try MLMultiArray(shape: [Self.batch as NSNumber], dataType: .float32)
    let b = try MLMultiArray(shape: [Self.batch as NSNumber], dataType: .float32)
    for start in stride(from: 0, to: n, by: Self.batch) {
      let count = min(Self.batch, n - start)
      try fill(x, tokens, start * Self.tokens, count * Self.tokens, 0)
      try fill(a, own, start, count, 1500)
      try fill(b, opponent, start, count, 1500)
      let input = try MLDictionaryFeatureProvider(dictionary: ["tokens": x, "elo_self": a, "elo_oppo": b])
      guard let y = try model.prediction(from: input).featureValue(for: "logits")?.multiArrayValue,
        y.dataType == .float32, y.shape.map(\.intValue) == [Self.batch, Self.moves]
      else { throw HumanModelException("unexpected output") }
      // Rows may be padded in memory, so copy them one at a time.
      let row = y.strides[0].intValue
      y.withUnsafeBytes { src in
        out.withUnsafeMutableBytes { dst in
          for i in 0..<count {
            dst.baseAddress!.advanced(by: (start + i) * Self.moves * f)
              .copyMemory(from: src.baseAddress!.advanced(by: i * row * f), byteCount: Self.moves * f)
          }
        }
      }
    }
    return out
  }

  /// Copy `count` floats from `offset` into the array, and pad the rest.
  private func fill(_ array: MLMultiArray, _ data: Data, _ offset: Int, _ count: Int, _ pad: Float) throws {
    let f = MemoryLayout<Float>.size
    array.withUnsafeMutableBytes { raw, _ in
      let dst = raw.bindMemory(to: Float.self)
      for i in count..<dst.count { dst[i] = pad }
      data.withUnsafeBytes { src in
        raw.baseAddress!.copyMemory(from: src.baseAddress!.advanced(by: offset * f), byteCount: count * f)
      }
    }
  }
}
