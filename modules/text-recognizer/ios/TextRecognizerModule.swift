import ExpoModulesCore
import UIKit
import Vision

/// On-device OCR with Apple Vision. Returns each recognized line with its box,
/// normalized to 0...1 with the origin at the top left, so JS can rebuild table rows.
public class TextRecognizerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TextRecognizer")

    AsyncFunction("recognize") { (uri: URL, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let data = try Data(contentsOf: uri)
          guard let image = UIImage(data: data), let cgImage = image.cgImage else {
            promise.reject("ERR_IMAGE", "Could not read the image")
            return
          }
          let request = VNRecognizeTextRequest { request, error in
            if let error = error {
              promise.reject("ERR_VISION", error.localizedDescription)
              return
            }
            let observations = (request.results as? [VNRecognizedTextObservation]) ?? []
            let lines: [[String: Any]] = observations.compactMap { obs in
              guard let candidate = obs.topCandidates(1).first else { return nil }
              let box = obs.boundingBox
              return [
                "text": candidate.string,
                "x": box.minX,
                "y": 1 - box.maxY,
                "width": box.width,
                "height": box.height,
              ]
            }
            promise.resolve(lines)
          }
          request.recognitionLevel = .accurate
          // Label text is mostly numbers and units, which language correction tends to "fix" wrongly.
          request.usesLanguageCorrection = false
          let handler = VNImageRequestHandler(
            cgImage: cgImage,
            orientation: CGImagePropertyOrientation(image.imageOrientation),
            options: [:]
          )
          try handler.perform([request])
        } catch {
          promise.reject("ERR_OCR", error.localizedDescription)
        }
      }
    }
  }
}

extension CGImagePropertyOrientation {
  init(_ orientation: UIImage.Orientation) {
    switch orientation {
    case .up: self = .up
    case .upMirrored: self = .upMirrored
    case .down: self = .down
    case .downMirrored: self = .downMirrored
    case .left: self = .left
    case .leftMirrored: self = .leftMirrored
    case .right: self = .right
    case .rightMirrored: self = .rightMirrored
    @unknown default: self = .up
    }
  }
}
