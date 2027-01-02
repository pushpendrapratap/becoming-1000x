import AppKit
import WebKit

/// Messages from the page. JavaScript calls `send(op, data)` (reader/app.js), which arrives here.
/// Replies go back as function calls through `js(_:)`. docs/architecture.md lists both directions.
/// Treat every value as untrusted: check its type and ignore anything unexpected.
extension ReaderWindow {
    func userContentController(
        _ controller: WKUserContentController, didReceive message: WKScriptMessage
    ) {
        guard message.webView === view, message.frameInfo.isMainFrame,
            let data = message.body as? [String: Any], let op = data["op"] as? String
        else { return }
        #if UITEST
            if handleTestMessage(op, data) { return }
        #endif

        switch op {
        // Library
        case "library": listLibrary()
        case "select": if let id = data["key"] as? String { select(id) }
        case "import": choosePDF()
        case "repo": chooseRepo()
        case "github":
            if let url = (data["url"] as? String).flatMap(GitHubAddress.complete) {
                offerRepository(url)
            } else {
                js("toast('Enter a public https://github.com/owner/repo URL.')")
            }
        case "quick": skipGeneratedQuestions()
        case "rewriteQuestions": rewriteQuestions(data)
        case "cancelImport":
            stopImport()
            js("closePanel()")
        case "pdf": NSWorkspace.shared.open(edition.appendingPathComponent("source.pdf"))
        case "auditPDF": auditPDF()

        // Progress
        case "save":
            if let state = data["value"] as? String {
                saveProgress(state, isRetry: data["retry"] as? Bool == true)
            }
        case "progressUnreadable": progressUnreadable = true  // From PageStart, before any save.
        case "reloadProgress":
            unsaved = false  // Nothing was saved since the page opened, by design.
            reopen()
        case "showProgress":
            NSWorkspace.shared.activateFileViewerSelecting([Shelf.placeOfProgress(in: edition)])
        case "resetProgress": setProgressAside()

        // Narration
        case "warm":
            if let items = data["ids"] as? [Int], items.count <= 8, let ids = data["keys"] as? [String],
                ids.count == items.count
            {
                warm(items, audioIDs: ids)
            }
        case "speak":
            if let text = data["t"] as? String, let token = data["token"] as? Int {
                speakWithSystemVoice(
                    text, voice: data["voice"] as? String ?? "",
                    speed: (data["rate"] as? NSNumber)?.floatValue ?? 1, token: token)
            }
        case "stop": stopSystemVoice()
        case "speaking": app.quietAll(except: self)
        case "playing":
            nowPlaying = data["active"] as? Bool == true
            // Control Center shows one title. A silent window must not replace the one that plays.
            if nowPlaying || !app.readers.contains(where: \.nowPlaying) {
                showNowPlaying(title: data["title"] as? String ?? "Cadence", active: nowPlaying)
            }

        // Spoken answers
        case "record": if let token = data["token"] as? Int { beginAnswer(token) }
        case "finishAnswer": if data["token"] as? Int == oralToken { recorder?.stop() }
        case "transcribeAgain": if let token = data["token"] as? Int { transcribeAgain(token) }
        case "cancelOral": cancelOral(keepRecording: data["keep"] as? Bool == true)
        case "assess": if let token = data["token"] as? Int { examine(token, data) }
        case "examSettings": examSettings()

        // Lessons. TutorMessages checks what these carry.
        case "lessonPlan": lessonPlan()
        case "lessonMake": makeLessons(data)
        case "lessonCancel": cancelLessons()
        case "warmLesson":
            if let wanted = TutorMessages.steps(data) {
                warmLesson(wanted.lesson, steps: wanted.steps, audioIDs: wanted.keys)
            }
        case "tutorSettings": tutorSettings()
        case "tutorModel": nameTutorModel()

        // Other apps
        case "shareMoment":
            if let position = data["position"] as? Int, let segment = data["segment"] as? String,
                let location = data["location"] as? String, let text = data["text"] as? String
            {
                shareMoment(
                    position: position, segment: segment, location: location, text: text,
                    suffix: data["suffix"] as? String ?? "", isCode: data["code"] as? Bool == true)
            }
        default: break
        }
    }

    private func saveProgress(_ state: String, isRetry: Bool) {
        guard !key.isEmpty else { return }
        guard !progressUnreadable else {
            unsaved = true
            js("saveFailed()")
            return
        }
        do {
            try Data(state.utf8).write(to: stateFile, options: .atomic)
            if unsaved || isRetry { js("saveRecovered()") }
            unsaved = false
        } catch {
            unsaved = true
            js("saveFailed()")
        }
    }

    /// Start over after an unreadable progress.json. The file is renamed, never deleted.
    private func setProgressAside() {
        guard progressUnreadable else { return }
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd-HHmmss"
        let name = "progress-unreadable-\(format.string(from: Date())).json"
        do {
            try FileManager.default.moveItem(at: stateFile, to: edition.appendingPathComponent(name))
            progressUnreadable = false
            js("progressReset(\(encoded(name)))")
        } catch {
            js("saveFailed()")
        }
    }
}
