// GALLERY CRYPTO 3D kit: Apple's on-device tools, wrapped as one small command.
//
//   gc-capture model  <images-folder> <out.usdz> [--detail reduced|medium|full|raw] [--sequential]
//       Builds a textured 3D model from 20–300 photos with Apple Object Capture
//       (RealityKit PhotogrammetrySession). Runs on the Mac's own chip; nothing is uploaded.
//   gc-capture cutout <in.jpg> <out.png>
//       Cuts the object out of a photo (Vision foreground mask, macOS 14+), transparent background.
//
// Build: swiftc -O -parse-as-library gc-capture.swift -o gc-capture
// Progress lines start with GC_PROGRESS, the final line with GC_DONE or GC_ERROR, so the kit can follow along.

import CoreImage
import Foundation
import RealityKit
import Vision

@main
struct GCCapture {
    static func main() async {
        let a = CommandLine.arguments
        guard a.count >= 4 else { usage() }
        do {
            switch a[1] {
            case "model": try await model(input: a[2], output: a[3], flags: Array(a.dropFirst(4)))
            case "cutout": try cutout(input: a[2], output: a[3])
            default: usage()
            }
        } catch {
            print("GC_ERROR \(error.localizedDescription)")
            exit(1)
        }
    }

    static func usage() -> Never {
        print("usage: gc-capture model <images-folder> <out.usdz> [--detail medium] [--sequential]\n       gc-capture cutout <in.jpg> <out.png>")
        exit(2)
    }

    static func model(input: String, output: String, flags: [String]) async throws {
        guard PhotogrammetrySession.isSupported else {
            throw NSError(domain: "gc", code: 1, userInfo: [NSLocalizedDescriptionKey: "Object Capture needs a Mac with Apple silicon (M1 or later) and macOS 12+."])
        }
        var detail = PhotogrammetrySession.Request.Detail.medium
        if let i = flags.firstIndex(of: "--detail"), i + 1 < flags.count {
            switch flags[i + 1] {
            case "preview": detail = .preview
            case "reduced": detail = .reduced
            case "full": detail = .full
            case "raw": detail = .raw
            default: detail = .medium
            }
        }
        var config = PhotogrammetrySession.Configuration()
        config.featureSensitivity = .high          // fabric and leather have little texture
        config.isObjectMaskingEnabled = true        // ignore the table and the room
        if flags.contains("--sequential") { config.sampleOrdering = .sequential }  // frames from a walk-around video

        let session = try PhotogrammetrySession(input: URL(fileURLWithPath: input, isDirectory: true), configuration: config)
        let outURL = URL(fileURLWithPath: output)
        try session.process(requests: [.modelFile(url: outURL, detail: detail)])

        for try await out in session.outputs {
            switch out {
            case .requestProgress(_, let fraction):
                print(String(format: "GC_PROGRESS %.3f", fraction)); fflush(stdout)
            case .invalidSample(let id, let reason):
                print("GC_WARN photo \(id) not usable: \(reason)"); fflush(stdout)
            case .skippedSample(let id):
                print("GC_WARN photo \(id) skipped"); fflush(stdout)
            case .requestError(_, let error):
                throw error
            case .requestComplete(_, _):
                print("GC_DONE \(outURL.path)"); fflush(stdout)
            case .processingCancelled:
                throw NSError(domain: "gc", code: 2, userInfo: [NSLocalizedDescriptionKey: "Cancelled."])
            case .processingComplete:
                return
            default:
                break
            }
        }
    }

    static func cutout(input: String, output: String) throws {
        guard #available(macOS 14.0, *) else {
            throw NSError(domain: "gc", code: 3, userInfo: [NSLocalizedDescriptionKey: "Cut-out needs macOS 14 or later."])
        }
        let url = URL(fileURLWithPath: input)
        guard let image = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else {
            throw NSError(domain: "gc", code: 4, userInfo: [NSLocalizedDescriptionKey: "Cannot read \(input)."])
        }
        let request = VNGenerateForegroundInstanceMaskRequest()
        let handler = VNImageRequestHandler(ciImage: image)
        try handler.perform([request])
        guard let result = request.results?.first else {
            throw NSError(domain: "gc", code: 5, userInfo: [NSLocalizedDescriptionKey: "No object found in the photo."])
        }
        let masked = try result.generateMaskedImage(ofInstances: result.allInstances, from: handler, croppedToInstancesExtent: false)
        let ci = CIImage(cvPixelBuffer: masked)
        let ctx = CIContext()
        guard let cs = CGColorSpace(name: CGColorSpace.sRGB) else { return }
        try ctx.writePNGRepresentation(of: ci, to: URL(fileURLWithPath: output), format: .RGBA8, colorSpace: cs)
        print("GC_DONE \(output)")
    }
}
