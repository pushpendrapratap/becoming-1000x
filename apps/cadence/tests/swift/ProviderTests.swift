import Foundation

/// Checks each online grader's request and reply handling with fake data. No network, no keys.
@main struct ProviderTests {
    static func main() throws {
        let json =
            #"{"results":[{"met":false,"feedback":"You changed two variables.","followUp":"What must stay fixed?"}]}"#
        let content: [String: Any] = ["type": "text", "text": json]
        typealias Obj = [String: Any]
        let fixtures: [(Provider, String, String, Obj)] = [
            (.claude, "api.anthropic.com", "x-api-key", ["content": [content]]),
            (
                .gemini, "generativelanguage.googleapis.com", "x-goog-api-key",
                ["candidates": [["content": ["parts": [["thought": true, "text": "skip"], content]]]]]
            ),
            (
                .grok, "api.grok.com", "Authorization",
                ["output": [["type": "message", "content": [["type": "output_text", "text": json]]]]]
            ),
        ]
        for (p, host, header, fixture) in fixtures {
            let req = try CloudExaminer.request(p, "question", "fake-test-key", p.defaultModel)
            precondition(req.url!.host == host && req.url!.scheme == "https")
            precondition(req.value(forHTTPHeaderField: header)!.hasSuffix("fake-test-key"))
            precondition(!req.url!.absoluteString.contains("fake-test-key"))
            precondition(!String(decoding: req.httpBody!, as: UTF8.self).contains("fake-test-key"))
            let data = try CloudExaminer.extract(p, JSONSerialization.data(withJSONObject: fixture))
            let grade = try CloudExaminer.parse(data, 1, "answer", p)
            precondition(
                grade.count == 1 && grade[0]["met"] as? Bool == false
                    && grade[0]["source"] as? String == p.rawValue)
            precondition((try? CloudExaminer.parse(data, 2, "answer", p)) == nil)
            precondition((try? CloudExaminer.extract(p, Data("{}".utf8))) == nil)
            precondition((try? CloudExaminer.request(p, "question", "unused", "../../bad")) == nil)
            print("PASS", p.rawValue)
        }
    }
}
