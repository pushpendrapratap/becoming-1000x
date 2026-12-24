import Foundation

/// Finds the other apps in this repository.
///
/// Every app is built inside `apps/<name>/`, so walking up from the running
/// bundle always reaches the checkout, wherever it was cloned. Set the
/// BECOMING_1000X_ROOT environment variable to override this in tests.
enum Repository {
    /// This file marks the top of a checkout.
    private static let marker = "shared/Repository.swift"

    static let root: URL? = {
        if let path = ProcessInfo.processInfo.environment["BECOMING_1000X_ROOT"] {
            return URL(fileURLWithPath: path)
        }
        var folder = Bundle.main.bundleURL.standardizedFileURL
        while folder.path != "/" {
            folder.deleteLastPathComponent()
            if FileManager.default.fileExists(atPath: folder.appendingPathComponent(marker).path) {
                return folder
            }
        }
        return nil
    }()

    /// A path relative to the top of the checkout, or nil if the app was moved out of it.
    static func file(_ path: String) -> URL? { root?.appendingPathComponent(path) }

    static var chiefApp: URL? { file("apps/chief-of-staff/Chief of Staff.app") }
    static var memoryApp: URL? { file("apps/memory-engine/Personal Memory Engine.app") }
    static var experimentLauncher: URL? { file("Review Experiments.command") }
    static func experimentReport(_ runID: String) -> URL? {
        file("apps/overnight/runs/" + runID + "/brief.html")
    }
}
