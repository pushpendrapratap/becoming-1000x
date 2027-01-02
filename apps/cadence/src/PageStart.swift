import Foundation

// Everything about opening a page that needs no window: the values it starts with, what its web
// view may load, and when to stop opening it again. ReaderPage.swift does the rest. Kept apart so
// that tests/swift/ProviderTests.swift can run it.

/// progress.json as it is on disk. Whether its text makes sense is for the page to say.
enum SavedProgress: Equatable {
    /// A new edition. Only a missing file means that.
    case none
    case text(String)
    case unreadable

    init(at file: URL) {
        do {
            let text = String(data: try Data(contentsOf: file), encoding: .utf8)
            self = text.map(Self.text) ?? .unreadable
        } catch CocoaError.fileReadNoSuchFile {
            self = .none
        } catch {
            self = .unreadable
        }
    }
}

/// What a page knows before its own scripts run: what this app can do, and the saved progress.
struct PageStart {
    struct Voice: Encodable { let name, id, lang: String }

    var newPDF = false
    var examiner = ""
    var tutor = ""
    var voices: [Voice] = []
    var progress = SavedProgress.none

    var script: String {
        """
        window.newPDF = \(newPDF);
        window.examinerLabel = \(encoded(examiner));
        window.tutorLabel = \(encoded(tutor));
        window.localVoices = \(encoded(voices));
        window.canAuditPDF = true;
        window.canChooseField = true;
        window.canRewriteQuestions = true;
        window.savedState = null;
        window.progressUnreadable = \(progress == .unreadable);
        \(readProgress)
        """
    }

    /// Only the page's own parser decides whether the file can be read. Foundation's differs from it
    /// in both directions: it accepts a comma too many, and it refuses half an emoji, which the page
    /// can write. A page that failed to read its progress starts empty, so the app has to know that
    /// before the first save. Messages keep their order, so this one is always earlier.
    private var readProgress: String {
        guard case .text(let text) = progress else { return "" }
        return """
            try {
              const saved = JSON.parse(\(encoded(text)));
              if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('not progress');
              window.savedState = saved;
            } catch {
              window.progressUnreadable = true;
              webkit.messageHandlers.cadence.postMessage({ op: 'progressUnreadable' });
            }
            """
    }
}

/// What to do when a web view wants to load something. It loads its page once. The saved progress in
/// `PageStart` is from the moment the view was made, so loading the page a second time would bring
/// back old progress, and the next click would save that over everything since. Whoever asks for that
/// (Reload, a form, WebKit itself) gets the page in a new view.
enum PageVisit {
    case load, reopen, refuse

    init(to address: URL?, page: URL, isMainFrame: Bool, isReload: Bool, wasLoaded: Bool) {
        guard isMainFrame, let address, address.standardizedFileURL == page.standardizedFileURL else {
            self = .refuse
            return
        }
        // A link to another place in the page only scrolls.
        let scrolls = address.fragment != nil && !isReload
        self = !wasLoaded || scrolls ? .load : .reopen
    }
}

/// Tells a page that stopped once from one that keeps stopping. The first is opened again. For the
/// second that would never end.
struct PageStops {
    private var times: [Date] = []

    /// Note that the page stopped. True for the third time within a minute, which starts a new count.
    mutating func isOneTooMany(at now: Date = Date()) -> Bool {
        times = times.filter { now.timeIntervalSince($0) < 60 } + [now]
        guard times.count >= 3 else { return false }
        times = []
        return true
    }
}

/// JSON text, which is also a safe JavaScript literal.
func encoded<T: Encodable>(_ value: T) -> String {
    String(decoding: try! JSONEncoder().encode(value), as: UTF8.self)
}
