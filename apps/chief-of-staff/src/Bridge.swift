import AVFoundation
import Cocoa
import UniformTypeIdentifiers
import WebKit

/// Answers requests from the planner page.
///
/// The page calls `native(op, value)` in src/planner/ui/workspace.js, which uses the browser's
/// prompt(). WebKit hands every prompt to this delegate and the page waits for the answer.
/// "OK" or data means success. An answer that starts with "!" is an error message for the person.
extension App: WKUIDelegate {
    func webView(
        _ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt op: String, defaultText value: String?,
        initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void
    ) {
        guard frame.isMainFrame else {
            completionHandler(nil)
            return
        }
        var result: String
        do { result = try answer(op, value ?? "") } catch { result = "!" + error.localizedDescription }
        completionHandler(result)
    }

    private func answer(_ op: String, _ value: String) throws -> String {
        if let result = try store.answer(op, value) { return result }
        switch op {
        case "speaking":
            return voice.isSpeaking ? "yes" : "no"
        case "speak":
            voice.stopSpeaking(at: .immediate)
            if !value.isEmpty { voice.speak(AVSpeechUtterance(string: value)) }
        case "copy":
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(value, forType: .string)
        case "import":
            return try chooseFile()
        case "openExperiments", "openReport", "inbox", "ackInbox", "passOn", "returnMoment", "restoreInbox",
            "discardInbox", "inboxCount":
            return try share(op, value)
        default:
            return "!Unsupported operation"
        }
        return "OK"
    }

    /// Lets the person pick one .ics or .json file. Returns its name and text, or "" if they cancel.
    private func chooseFile() throws -> String {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [UTType.json, UTType(filenameExtension: "ics")!]
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        guard panel.runModal() == .OK, let url = panel.url else { return "" }
        guard (try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0) < 2_000_000 else {
            return "!Choose a file smaller than 2 MB."
        }
        let text = try String(contentsOf: url, encoding: .utf8)
        let file = ["name": url.lastPathComponent, "text": text]
        return String(data: try JSONSerialization.data(withJSONObject: file), encoding: .utf8)!
    }

    /// The Shared inbox and links to the other apps. The demo workspace may not use them, so that
    /// made-up items never mix with real ones. shared/Handoff.swift checks and stores the messages.
    private func share(_ op: String, _ value: String) throws -> String {
        guard store.personalIsSelected else { throw Handoff.Problem("Switch to Personal to share.") }
        switch op {
        case "openExperiments":
            guard let launcher = Repository.experimentLauncher, NSWorkspace.shared.open(launcher) else {
                throw Handoff.Problem("Open Review Experiments.command at the top of the repository.")
            }
        case "openReport":
            guard NSWorkspace.shared.open(try Handoff.report(value)) else {
                throw Handoff.Problem("Report could not be opened.")
            }
        case "restoreInbox":
            let row = try JSONDecoder().decode(Handoff.self, from: Data(value.utf8))
            try row.validate("chief")
            if try !Handoff.pending("chief").contains(where: { $0.id == row.id }) { try row.write() }
        case "discardInbox":
            try Handoff.discard("chief", value)
        case "inboxCount":
            return String(try Handoff.count("chief"))
        case "inbox":
            return String(decoding: try JSONEncoder().encode(Handoff.pending("chief")), as: UTF8.self)
        case "ackInbox":
            try Handoff.acknowledge("chief", value)
        case "returnMoment":
            guard Handoff.validMoment(value), let url = URL(string: value), NSWorkspace.shared.open(url)
            else { throw Handoff.Problem("Open Cadence once, then try again.") }
        case "passOn":
            return try passOn(value)
        default:
            return "!Unsupported operation"
        }
        return "OK"
    }

    /// Opens the Share dialog. Returns what happened, or "" if the person cancels.
    private func passOn(_ value: String) throws -> String {
        let request = try JSONDecoder().decode([String: String].self, from: Data(value.utf8))
        guard let target = request["target"], ["memory", "overnight"].contains(target) else {
            throw Handoff.Problem("Invalid destination.")
        }
        let links = try request["moments"].map {
            try JSONDecoder().decode([String].self, from: Data($0.utf8))
        }
        return Handoff.compose(
            origin: "Chief of Staff", location: request["location"] ?? "Chief",
            text: request["text"] ?? "", project: request["project"] ?? "Inbox",
            moment: request["moment"].flatMap { $0.isEmpty ? nil : $0 }, moments: links,
            parent: request["parent"], runID: request["runID"], targets: [target]) ?? ""
    }
}
