// Draws the app icon. Run it only to change the design, then rebuild the app:
//
//     cd apps/voice-to-work/build
//     swift ../resources/make-icon.swift
//     iconutil -c icns Voice.iconset -o ../resources/Voice.icns

import AppKit

let dir = URL(fileURLWithPath: "Voice.iconset")
try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let n = size * scale
        let bmp = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: n, pixelsHigh: n, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bmp)
        let ctx = NSGraphicsContext.current!.cgContext
        ctx.scaleBy(x: CGFloat(n) / 1024, y: CGFloat(n) / 1024)
        let base = NSBezierPath(
            roundedRect: NSRect(x: 91, y: 91, width: 842, height: 842), xRadius: 201, yRadius: 201)
        NSGradient(
            starting: NSColor(srgbRed: 0.14, green: 0.27, blue: 0.29, alpha: 1),
            ending: NSColor(srgbRed: 0.035, green: 0.068, blue: 0.1, alpha: 1))!.draw(
                in: base, angle: -67)
        let heights = [130, 280, 474, 246, 366, 198, 100]
        for (i, h) in heights.enumerated() {
            let r = NSRect(
                x: CGFloat(238 + 82 * i), y: CGFloat(512 - h / 2), width: 56, height: CGFloat(h))
            NSColor(srgbRed: 0.42 + Double(i) * 0.055, green: 0.94, blue: 0.76, alpha: 1).setFill()
            NSBezierPath(roundedRect: r, xRadius: 28, yRadius: 28).fill()
        }
        NSGraphicsContext.restoreGraphicsState()
        let name = "icon_\(size)x\(size)" + (scale == 2 ? "@2x" : "") + ".png"
        try bmp.representation(using: .png, properties: [:])!.write(
            to: dir.appendingPathComponent(name))
    }
}
