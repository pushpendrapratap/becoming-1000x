// Check an older PDF locally without importing it again or changing the edition.
import WebKit

extension ReaderWindow {
    func stopCoverage() {
        if let process = coverageProcess, process.isRunning { process.terminate() }
        coverageProcess = nil
    }

    func auditPDF() {
        guard !key.isEmpty, coverageProcess == nil, let origin = view else { return }
        let process = Locations.pythonProcess("pdf_coverage.py", [edition.path])
        let output = Pipe()
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        do {
            try process.run()
        } catch {
            origin.evaluateJavaScript("SourceAudit.receive(null)", completionHandler: nil)
            return
        }
        coverageProcess = process
        // A whole book can be several MB. Drain the pipe before waiting for exit.
        DispatchQueue.global(qos: .userInitiated).async { [weak self, weak origin] in
            let report: String?
            do {
                let bytes = try output.fileHandleForReading.readToEnd()
                process.waitUntilExit()
                report = process.terminationStatus == 0 ? bytes.flatMap { String(data: $0, encoding: .utf8) } : nil
            } catch {
                if process.isRunning { process.terminate() }
                report = nil
            }
            DispatchQueue.main.async {
                guard let self, let origin, self.view === origin, self.coverageProcess === process else { return }
                self.coverageProcess = nil
                origin.evaluateJavaScript("SourceAudit.receive(\(encoded(report)))", completionHandler: nil)
            }
        }
    }
}
