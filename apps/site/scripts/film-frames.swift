// The film check's reader (#491), compiled and run by film-check.mjs.
//   film-frames grid <film> <columns>            one line per frame: `{"t":seconds,"cells":base64}`, the mean
//                                                colour (r, g, b, a byte each) of every area, row by row
//   film-frames save <film> <folder> <n> [<n>…]  frames n, counted from 0, as <n>.png
import AVFoundation
import CoreImage

let args = CommandLine.arguments
let asset = AVURLAsset(url: URL(fileURLWithPath: args[2]))

/// Every frame of the film in order, with its number and time.
func eachFrame(_ body: (Int, Double, CVPixelBuffer) throws -> Void) async throws {
  guard let track = try await asset.loadTracks(withMediaType: .video).first else { fatalError("no film in the file") }
  let reader = try AVAssetReader(asset: asset)
  let format = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
  let output = AVAssetReaderTrackOutput(track: track, outputSettings: format)
  reader.add(output)
  reader.startReading()
  var n = 0
  while let sample = output.copyNextSampleBuffer() {
    guard let pixels = CMSampleBufferGetImageBuffer(sample) else { continue }
    try autoreleasepool { try body(n, CMSampleBufferGetPresentationTimeStamp(sample).seconds, pixels) }
    n += 1
  }
  if reader.status == .failed { throw reader.error! }
}

if args[1] == "grid" {
  let columns = Int(args[3])!
  let step = 2  // every second pixel is enough for a mean
  try await eachFrame { _, time, pixels in
    CVPixelBufferLockBaseAddress(pixels, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pixels, .readOnly) }
    let (width, height) = (CVPixelBufferGetWidth(pixels), CVPixelBufferGetHeight(pixels))
    let line = CVPixelBufferGetBytesPerRow(pixels)
    let p = CVPixelBufferGetBaseAddress(pixels)!.assumingMemoryBound(to: UInt8.self)
    let rows = Int((Double(columns * height) / Double(width)).rounded())
    var sums = [Int](repeating: 0, count: columns * rows * 3)
    var counts = [Int](repeating: 0, count: columns * rows)
    for y in stride(from: 0, to: height, by: step) {
      let row = y * rows / height
      for x in stride(from: 0, to: width, by: step) {
        let cell = row * columns + x * columns / width
        let i = y * line + x * 4
        counts[cell] += 1
        for c in 0..<3 { sums[cell * 3 + c] += Int(p[i + 2 - c]) }
      }
    }
    let cells = Data(sums.indices.map { UInt8(sums[$0] / max(1, counts[$0 / 3])) })
    print("{\"t\":\(time),\"cells\":\"\(cells.base64EncodedString())\"}")
  }
} else {
  let wanted = Set(args[4...].map { Int($0)! })
  let context = CIContext()
  try await eachFrame { n, _, pixels in
    guard wanted.contains(n) else { return }
    let file = URL(fileURLWithPath: args[3]).appendingPathComponent(String(format: "%04d.png", n))
    let colours = CGColorSpace(name: CGColorSpace.sRGB)!
    try context.writePNGRepresentation(
      of: CIImage(cvPixelBuffer: pixels), to: file, format: .RGBA8, colorSpace: colours)
  }
}
