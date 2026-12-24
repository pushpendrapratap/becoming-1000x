import Foundation

/// Every file location the app uses. If something moves on disk, change it here.
///
/// `home` is the folder that contains Cadence.app (normally apps/cadence). The Python
/// scripts have the matching list in pipeline/paths.py.
enum Locations {
    #if UITEST
        /// UI tests run a bare executable inside a disposable copy of apps/cadence.
        static let home = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    #else
        static let home = Bundle.main.bundleURL.deletingLastPathComponent()
    #endif

    /// The web interface. WebKit may read this folder and nothing else.
    static let reader = home.appendingPathComponent("reader")
    /// One folder per imported book or repository. Private and never committed.
    static let library = reader.appendingPathComponent("library")
    /// Shown while the library is empty.
    static let welcomePage = reader.appendingPathComponent("welcome.html")

    /// A process for one of the scripts in pipeline/, using the environment made by setup.sh.
    static func pythonProcess(_ script: String, _ arguments: [String]) -> Process {
        let process = Process()
        process.currentDirectoryURL = home
        process.executableURL = home.appendingPathComponent(".venv/bin/python3")
        process.arguments = ["-u", home.appendingPathComponent("pipeline/" + script).path] + arguments
        return process
    }
}
