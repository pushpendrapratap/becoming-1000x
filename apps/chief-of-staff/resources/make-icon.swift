// Draws the app icon and writes Chief.icns beside this file.
// Only needed after changing the drawing: swift resources/make-icon.swift
import Cocoa

let here = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
let iconset = FileManager.default.temporaryDirectory.appendingPathComponent(
    "Chief-\(UUID().uuidString).iconset")
try FileManager.default.createDirectory(at: iconset, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: iconset) }

/// A star with four points. The drawing area is 40 by 40 units.
func star(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat) {
    let path = NSBezierPath()
    path.move(to: NSPoint(x: x - radius, y: y))
    let corners: [(CGFloat, CGFloat)] = [
        (-0.21, 0.21), (0, 1), (0.21, 0.21), (1, 0), (0.21, -0.21), (0, -1), (-0.21, -0.21),
    ]
    for (dx, dy) in corners { path.line(to: NSPoint(x: x + dx * radius, y: y + dy * radius)) }
    path.close()
    path.fill()
}

func draw(pixels: Int) -> Data {
    let bitmap = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8, samplesPerPixel: 4,
        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    NSGraphicsContext.current!.cgContext.scaleBy(x: CGFloat(pixels) / 40, y: CGFloat(pixels) / 40)

    NSColor(srgbRed: 0.08, green: 0.34, blue: 0.275, alpha: 1).setFill()
    NSBezierPath(roundedRect: NSRect(x: 3, y: 3, width: 34, height: 34), xRadius: 8, yRadius: 8).fill()
    NSColor(srgbRed: 0.98, green: 0.88, blue: 0.67, alpha: 1).setFill()
    star(19.5, 19.5, 13)
    NSColor.white.setFill()
    star(28.3, 28.3, 3.6)
    return bitmap.representation(using: .png, properties: [:])!
}

// iconutil expects exactly these file names.
for size in [16, 32, 128, 256, 512] {
    try draw(pixels: size).write(to: iconset.appendingPathComponent("icon_\(size)x\(size).png"))
    try draw(pixels: size * 2).write(to: iconset.appendingPathComponent("icon_\(size)x\(size)@2x.png"))
}

let iconutil = Process()
iconutil.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
iconutil.arguments = ["-c", "icns", iconset.path, "-o", here.appendingPathComponent("Chief.icns").path]
try iconutil.run()
iconutil.waitUntilExit()
guard iconutil.terminationStatus == 0 else { fatalError("iconutil could not write Chief.icns") }
print("Wrote \(here.path)/Chief.icns")
