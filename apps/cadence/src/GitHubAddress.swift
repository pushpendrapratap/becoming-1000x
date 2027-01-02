import Foundation

/// The address of a public repository, as people type or copy it. Kept apart so that
/// tests/swift/ProviderTests.swift can run it.
enum GitHubAddress {
    /// The address with https:// and without www., however much of that was given. Nil if it leads to
    /// another site. What follows is for import_repo.py to judge, which also says what is wrong with it.
    static func complete(_ text: String) -> String? {
        let address = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let start = address.range(
            of: #"^(https?://)?(www\.)?github\.com/"#, options: [.regularExpression, .caseInsensitive])
        return start.map { "https://github.com/" + address[$0.upperBound...] }
    }
}
