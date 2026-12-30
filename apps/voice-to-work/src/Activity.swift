// Exactly one operation owns the recorder or draft. Stop drains an input, cancel revokes ownership.
import Foundation

enum Activity: Hashable {
    case idle, preparing(UUID), listening(UUID), transcribing(UUID), rewriting(UUID)

    enum Event: Hashable {
        case record(UUID), file(UUID), rewrite(UUID), listen(UUID), stop, finish(UUID), cancel
    }

    var captureID: UUID? {
        switch self {
        case .preparing(let id), .listening(let id), .transcribing(let id): id
        case .idle, .rewriting: nil
        }
    }

    /// Refuse late callbacks even if another operation is in the same phase.
    mutating func apply(_ event: Event) -> Bool {
        switch (self, event) {
        case (.idle, .record(let id)): self = .preparing(id)
        case (.idle, .file(let id)): self = .transcribing(id)
        case (.idle, .rewrite(let id)): self = .rewriting(id)
        case (.preparing(let owner), .listen(let id)) where owner == id: self = .listening(id)
        case (.listening(let id), .stop): self = .transcribing(id)
        case (.rewriting(let owner), .finish(let id)) where owner == id: self = .idle
        case (_, .finish(let id)) where captureID == id: self = .idle
        case (_, .cancel) where self != .idle: self = .idle
        default: return false
        }
        return true
    }
}
