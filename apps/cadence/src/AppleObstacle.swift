import FoundationModels

/// Why Apple Intelligence cannot grade on this Mac now, and what the learner can do about it.
///
/// Without this an account chosen in Setup would seem to do nothing. It grades what Apple Intelligence
/// declines, and when that is off nothing is declined. Sending every answer needs a choice of its own.
struct AppleObstacle {
    let fact: String
    /// What makes it work, or "" when nothing does.
    let remedy: String

    /// Nil while Apple Intelligence can grade.
    static var now: AppleObstacle? {
        guard case .unavailable(let reason) = SystemLanguageModel.default.availability else { return nil }
        switch reason {
        case .appleIntelligenceNotEnabled:
            return AppleObstacle(
                fact: "Apple Intelligence is off.",
                remedy: "Turn it on in System Settings › Apple Intelligence & Siri")
        case .modelNotReady:
            return AppleObstacle(
                fact: "macOS is still preparing Apple Intelligence.", remedy: "Try again later")
        case .deviceNotEligible:
            return AppleObstacle(fact: "This Mac cannot run Apple Intelligence.", remedy: "")
        @unknown default:
            return AppleObstacle(fact: "Apple Intelligence is not available on this Mac.", remedy: "")
        }
    }

    /// What the learner can do. `other` is a way without Apple Intelligence.
    func advice(or other: String) -> String {
        remedy.isEmpty ? "\(fact) You can \(other)." : "\(fact) \(remedy), or \(other)."
    }
    func advice(for examiner: Provider) -> String {
        advice(
            or: examiner == .local
                ? "continue with the offline case"
                : "choose Every answer in Examiner Settings to let \(examiner.title) grade")
    }
}
