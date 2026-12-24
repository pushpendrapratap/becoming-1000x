// The two local language models: text to vector (BGE) and question plus passage to answer
// span (RoBERTa). This file turns text into tokens, calls ModelRunner.cpp and turns the
// numbers back into something Swift can use. Deciding whether an answer is good enough
// happens in SemanticSearch.swift and SemanticSupport.swift.
import Accelerate
import Foundation

enum Models {
    #if TESTING
        // test.sh runs in apps/memory-engine and reads the shared download folder.
        static let folder = URL(fileURLWithPath: "../../models", isDirectory: true)
    #else
        static let folder = Bundle.main.bundleURL.appendingPathComponent("Contents/Resources/Models")
    #endif
    static let embeddingModel = "bge-small-en-v1.5-quantized.onnx"
    static let embeddingVocabulary = "bge-small-en-v1.5-vocab.txt"
    static let readerModel = "roberta-base-squad2-quantized.onnx"
    static let readerTokenizer = "roberta-base-squad2-tokenizer.json"

    /// Raw model output, or nil if the model file is missing or the model failed.
    /// Callers treat nil as "no opinion", so search falls back to Classic results.
    static func run(_ ids: [Int64], reading: Bool) -> [Float]? {
        let path = folder.appendingPathComponent(reading ? readerModel : embeddingModel).path
        var scores = [Float](repeating: 0, count: reading ? ids.count * 2 : 384)
        guard ids.count <= 512,
            runLocalModel(path, reading ? 1 : 0, ids, Int32(ids.count), &scores) == 1,
            scores.allSatisfy(\.isFinite)
        else { return nil }
        return scores
    }

    // MARK: Text to vector (BGE, BERT uncased WordPiece tokens)

    /// Token to id. The id of a token is its line number in the vocabulary file.
    static let vocab: [String: Int64] = {
        guard
            let s = try? String(
                contentsOf: folder.appendingPathComponent(embeddingVocabulary), encoding: .utf8)
        else { return [:] }
        var v = [String: Int64]()
        for (i, key) in s.lines.enumerated() { v[key] = Int64(i) }
        return v
    }()
    static let words = try! NSRegularExpression(pattern: #"[\p{L}\p{N}]+|[^\s\p{C}]"#)

    /// A 384-number vector of length 1, so a dot product of two vectors is their cosine similarity.
    static func embed(_ s: String) -> [Float]? {
        // Special tokens in this vocabulary: 100 = unknown, 101 = [CLS] (start), 102 = [SEP] (end).
        guard vocab["[CLS]"] == 101 else { return nil }
        let t = String(s.prefix(3000)).lowercased().folding(
            options: .diacriticInsensitive, locale: Locale(identifier: "en"))
        var ids: [Int64] = [101]
        for m in words.matches(in: t, range: NSRange(t.startIndex..., in: t)) {
            guard let r = Range(m.range, in: t) else { continue }
            // WordPiece: take the longest known prefix, then continue with "##" pieces.
            var w = t[r]
            let base = ids.count
            while !w.isEmpty {
                var end = min(100, w.count)
                var found = false
                while end > 0 {
                    if let id = vocab[(ids.count == base ? "" : "##") + String(w.prefix(end))] {
                        ids.append(id)
                        w = w.dropFirst(end)
                        found = true
                        break
                    }
                    end -= 1
                }
                if !found {
                    ids.removeSubrange(base...)
                    ids.append(100)
                    break
                }
            }
            if ids.count >= 510 { break }
        }
        guard let x = run(Array(ids.prefix(511)) + [102], reading: false) else { return nil }
        return vDSP.divide(x, max(0.00001, sqrt(vDSP.dot(x, x))))
    }

    // MARK: Question and passage to answer span (RoBERTa, byte-level BPE tokens)

    /// One token with its position in the original UTF-8 bytes, so the chosen answer can be
    /// cut out of the passage exactly as written.
    struct Piece {
        let id: Int64
        let start: Int
        let end: Int
    }

    /// The parts of the Hugging Face tokenizer.json that are used here.
    struct Tokenizer: Decodable {
        let vocab: [String: Int64]
        let merges: [[String]]
    }
    private struct TokenizerFile: Decodable { let model: Tokenizer }
    static let tokenizer: Tokenizer? = {
        guard let d = try? Data(contentsOf: folder.appendingPathComponent(readerTokenizer)) else {
            return nil
        }
        return (try? JSONDecoder().decode(TokenizerFile.self, from: d))?.model
    }()
    /// "left right" to merge priority. Lower merges first.
    static let mergeRanks: [String: Int] = {
        var d = [String: Int]()
        for (i, p) in (tokenizer?.merges ?? []).enumerated() { d[p.joined(separator: " ")] = i }
        return d
    }()
    /// Byte-level BPE spells every byte as one printable character. Bytes that are already
    /// printable stand for themselves, the rest take the code points from 256 up.
    static let byteCharacters: [String] = {
        var extra = 255
        return (0...255).map { n in
            if (33...126).contains(n) || (161...172).contains(n) || n >= 174 {
                return String(UnicodeScalar(n)!)
            }
            extra += 1
            return String(UnicodeScalar(extra)!)
        }
    }()
    static let segments = try! NSRegularExpression(
        pattern: #"'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+"#)

    static func encode(_ t: String, maxCount: Int = 510) -> [Piece] {
        guard let tokenizer else { return [] }
        var result = [Piece]()
        let ns = t as NSString
        var offset = 0
        for m in segments.matches(in: t, range: NSRange(location: 0, length: ns.length)) {
            var a = ns.substring(with: m.range).utf8.map { byteCharacters[Int($0)] }
            // Very long unbroken strings are left as bytes to bound pathological input.
            while a.count > 1 && a.count <= 128 {
                var best = Int.max
                var index = 0
                for i in 1..<a.count {
                    if let rank = mergeRanks[a[i - 1] + " " + a[i]], rank < best {
                        best = rank
                        index = i
                    }
                }
                if best == Int.max { break }
                a[index - 1] += a[index]
                a.remove(at: index)
            }
            for token in a {
                // One character per byte, so the character count is the byte length.
                let end = offset + token.unicodeScalars.count
                result.append(Piece(id: tokenizer.vocab[token] ?? 3, start: offset, end: end))
                offset = end
                if result.count >= maxCount { return result }
            }
        }
        return result
    }

    struct Selection {
        /// The words of the passage that best answer the question.
        let span: String
        /// Score of the span minus the score of "this passage has no answer". Higher is surer.
        /// This is a raw model score, not a probability.
        let margin: Float
    }

    static func read(_ question: [Piece], _ passage: String) -> Selection? {
        guard !question.isEmpty, question.count <= 100 else { return nil }
        let context = encode(passage, maxCount: 508 - question.count)
        guard !context.isEmpty else { return nil }
        // RoBERTa input: <s> question </s></s> passage </s>, where <s> is 0 and </s> is 2.
        var prefix: [Int64] = [0]
        prefix.append(contentsOf: question.map(\.id))
        prefix.append(contentsOf: [2, 2])
        var ids = prefix
        ids.append(contentsOf: context.map(\.id))
        ids.append(2)
        guard let y = run(ids, reading: true) else { return nil }
        // y holds a start score per token, then an end score per token. Try every span of
        // up to 64 tokens and keep the best total.
        let n = ids.count
        var value = -Float.infinity
        var start = 0
        var end = 0
        for i in context.indices {
            for j in i..<min(i + 64, context.count) {
                let score = y[prefix.count + i] + y[n + prefix.count + j]
                if score > value {
                    value = score
                    start = i
                    end = j
                }
            }
        }
        let bytes = Array(passage.utf8)[context[start].start..<context[end].end]
        guard let span = String(bytes: bytes, encoding: .utf8)?.trim, !span.isEmpty,
            passage.contains(span)
        else { return nil }
        // Both scores of the first token <s> together mean "no answer in this passage".
        return Selection(span: span, margin: value - y[0] - y[n])
    }
}
