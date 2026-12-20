import CoreML
import ExpoModulesCore
import UIKit
import Vision

/// Names the dish in a photo with the bundled Core ML classifier (converted in CI from the
/// models release, see scripts/coreml). Returns the top-k dish labels with probabilities.
///
/// Preprocessing matches training: the central square covering 87.5% of the short side
/// (= resize short side to 329, center crop 288), scaled to 288x288. Normalization and
/// softmax are inside the model.
public class DishClassifierModule: Module {
  private var model: VNCoreMLModel?
  private let queue = DispatchQueue(label: "foodwatch.dish-classifier", qos: .userInitiated)

  public func definition() -> ModuleDefinition {
    Name("DishClassifier")

    Function("isModelBundled") { () -> Bool in
      return DishClassifierModule.bundledModelURL() != nil
    }

    AsyncFunction("classify") { (uri: URL, topK: Int, promise: Promise) in
      self.queue.async {
        do {
          let vnModel = try self.loadModel()
          let data = try Data(contentsOf: uri)
          guard let image = UIImage(data: data), let cgImage = image.cgImage,
                let square = DishClassifierModule.centerSquare(cgImage) else {
            promise.reject("ERR_IMAGE", "Could not read the image")
            return
          }
          let request = VNCoreMLRequest(model: vnModel)
          request.imageCropAndScaleOption = .scaleFill
          let handler = VNImageRequestHandler(
            cgImage: square,
            orientation: DishClassifierModule.orientation(image.imageOrientation),
            options: [:]
          )
          try handler.perform([request])
          let results = (request.results as? [VNClassificationObservation]) ?? []
          let top = results.sorted { $0.confidence > $1.confidence }.prefix(max(1, topK))
          promise.resolve(top.map { ["label": $0.identifier, "prob": Double($0.confidence)] })
        } catch {
          promise.reject("ERR_CLASSIFY", error.localizedDescription)
        }
      }
    }
  }

  static func bundledModelURL() -> URL? {
    return Bundle.main.url(forResource: "dish_classifier", withExtension: "mlmodelc")
      ?? Bundle.main.url(forResource: "dish_classifier", withExtension: "mlmodel")
  }

  /// Loads the model once. A raw .mlmodel is compiled on first use and the result cached;
  /// the cache name includes the file size, so an app update with a new model recompiles.
  private func loadModel() throws -> VNCoreMLModel {
    if let model = model { return model }
    guard let url = DishClassifierModule.bundledModelURL() else { throw ClassifierError.missing }
    var compiled = url
    if url.pathExtension == "mlmodel" {
      let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int) ?? 0
      let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      let dest = caches.appendingPathComponent("dish_classifier-\(size).mlmodelc")
      if !FileManager.default.fileExists(atPath: dest.path) {
        let tmp = try MLModel.compileModel(at: url)
        try? FileManager.default.removeItem(at: dest)
        try FileManager.default.moveItem(at: tmp, to: dest)
      }
      compiled = dest
    }
    let config = MLModelConfiguration()
    config.computeUnits = .all
    let vnModel = try VNCoreMLModel(for: try MLModel(contentsOf: compiled, configuration: config))
    model = vnModel
    return vnModel
  }

  /// Central square covering 87.5% of the short side. Symmetric, so the photo's
  /// orientation doesn't matter for where it is.
  static func centerSquare(_ image: CGImage) -> CGImage? {
    let side = Int(Double(min(image.width, image.height)) * 0.875)
    let rect = CGRect(x: (image.width - side) / 2, y: (image.height - side) / 2, width: side, height: side)
    return image.cropping(to: rect)
  }

  static func orientation(_ o: UIImage.Orientation) -> CGImagePropertyOrientation {
    switch o {
    case .up: return .up
    case .upMirrored: return .upMirrored
    case .down: return .down
    case .downMirrored: return .downMirrored
    case .left: return .left
    case .leftMirrored: return .leftMirrored
    case .right: return .right
    case .rightMirrored: return .rightMirrored
    @unknown default: return .up
    }
  }
}

enum ClassifierError: LocalizedError {
  case missing

  var errorDescription: String? {
    switch self {
    case .missing: return "The dish classifier model is not in this build."
    }
  }
}
