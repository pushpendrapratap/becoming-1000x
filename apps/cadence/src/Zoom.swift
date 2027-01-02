import Foundation

/// How large the page is shown, as chosen in the View menu. Kept apart so that
/// tests/swift/ProviderTests.swift can run it.
enum Zoom {
    static let steps = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8]

    /// The next step, or the same zoom at the end of the range.
    static func larger(than zoom: Double) -> Double { steps.first { $0 > zoom } ?? zoom }
    static func smaller(than zoom: Double) -> Double { steps.last { $0 < zoom } ?? zoom }

    /// What was chosen before. 0 stands for nothing.
    static func restored(_ saved: Double) -> Double { steps.contains(saved) ? saved : 1 }

    /// The least room for the page. Its styles are made for 900 by 588 points or more, and a zoom
    /// makes each of these points larger. No window has to be larger than its screen.
    static func leastRoom(at zoom: Double, available: CGSize) -> CGSize {
        CGSize(
            width: min((900 * zoom).rounded(), available.width),
            height: min((588 * zoom).rounded(), available.height))
    }

    /// `frame` made large enough. Its title bar stays where it is, unless the window would then leave
    /// the screen. The y axis points up, so that is the upper edge.
    static func grow(_ frame: CGRect, to least: CGSize, on screen: CGRect) -> CGRect {
        let width = max(frame.width, least.width)
        let height = max(frame.height, least.height)
        guard width > frame.width || height > frame.height else { return frame }
        return CGRect(
            x: max(screen.minX, min(frame.minX, screen.maxX - width)), y: max(screen.minY, frame.maxY - height),
            width: width, height: height)
    }
}
