// Semantic search ("Semantic 2.0" in the app): finds passages by meaning and offers one as
// the answer only if SemanticSupport.swift accepts it.
//
//   question -> Classic result ---- kept as is for handoffs, conflicts, yes/no and double
//            |                      questions and exact facts, where Classic is stronger
//            -> five closest passages by vector -> check the top three in order
//               -> accepted: offered as the answer      none accepted: shown as leads
import Accelerate
import Foundation

extension Passage {
    /// The text without a leading date stamp such as "2026-01-31 Report:". The stamp says when
    /// a line was written, which is not evidence for when something happened.
    var textWithoutStamp: String {
        text.replacingOccurrences(
            of: #"^\d{4}-\d\d-\d\d\s+(?:[A-Za-z]+:\s*)?"#, with: "", options: .regularExpression)
    }

    /// Stores the BGE vector. Leaves it empty for text that tries to instruct an AI.
    mutating func prepareEmbedding() {
        guard !text.unsafeInstruction, let v = Models.embed(text) else { return }
        bgeSmallV1 = v.withUnsafeBytes { Data($0) }
    }

    /// Similarity in meaning to a question's vector, or -1 without a stored vector.
    func dense(_ query: [Float]) -> Float {
        guard let data = bgeSmallV1, data.count == query.count * 4 else { return -1 }
        return data.withUnsafeBytes { vDSP.dot(query, $0.bindMemory(to: Float.self)) }
    }
}

extension Library {
    /// The five closest passages, plus Classic's favourite in third place if it is not among them.
    func candidates(_ question: String, _ project: String?, _ v: [Float], _ classic: Answer)
        -> [Hit]
    {
        var seen = Set<String>()
        var pool = [Hit]()
        let words = Set(tokens(question).map(stem))
        let head = classic.hits.first?.id
        for doc in docs.sorted(by: { $0.name.count < $1.name.count })
        where project == nil || project == doc.project {
            for p in doc.items where !p.text.unsafeInstruction {
                if !seen.insert(doc.project + "\n" + p.text.norm).inserted { continue }
                var h = Hit(doc: doc, part: p)
                h.cosine = p.dense(v)
                h.overlap = words.intersection(Set(p.terms.map(stem))).count
                // Shared words only break near ties.
                h.score = h.cosine + 0.045 * Float(h.overlap) / Float(max(1, words.count))
                pool.append(h)
            }
        }
        pool.sort { $0.score > $1.score }
        var top = Array(pool.prefix(5))
        if let head, !top.contains(where: { $0.id == head }),
            let h = pool.first(where: { $0.id == head })
        {
            top.insert(h, at: min(top.count, 2))
        }
        return top
    }

    /// `project` is nil for all projects. Can be slow (tens to hundreds of milliseconds), so call
    /// it off the main thread. Returns an empty answer early if its task is cancelled.
    func semantic(_ question: String, _ project: String?) -> Answer {
        guard !question.trim.isEmpty, !tokens(question).isEmpty || asksForHandoff(question) else {
            return Answer()
        }
        let classic = ask(question, project)
        if classic.resume || classic.conflict
            || question.norm.matches(
                #"\band (did|does|was|were|how|when|why|who|what|where|which|is|can)\b|^(did|do|is|are|was|were|has|have)\b"#
            )
        {
            return classic
        }
        if docs.isEmpty || Task.isCancelled { return Answer() }
        guard question.count <= 600 else { return Answer(hits: classic.hits, supportedCount: 0) }
        let check = SemanticSupport(question)
        if classic.certain, let first = classic.hits.first, check.compatible(first) {
            // Classic is reliable for tagged notes, code identifiers and explicit revisions.
            if first.part.kind != "Excerpt" || first.doc.pdf || first.doc.path.ext == "patch"
                || first.part.identifiers?.isEmpty == false
                    && !["txt", "md", "json"].contains(first.doc.path.ext) && !first.doc.note
                || first.part.text.matches(
                    #"\b(moved|rescheduled|revised|updated|postponed|supersedes|corrected)\b"#)
                    && !first.part.date.hasPrefix("modified")
            {
                return classic
            }
        }
        // Without a working model, show Classic's passages as leads.
        guard let v = Models.embed(question) else {
            return Answer(hits: classic.hits, supportedCount: 0)
        }
        var top = candidates(question, project, v, classic)
        guard let best = top.first else { return Answer() }
        if classic.certain, let h = top.first(where: { $0.id == classic.hits.first?.id }),
            check.compatible(h), question.norm.hasPrefix("why "),
            h.part.text.matches(#"\b(because|since|to|so that)\b"#),
            h.overlap >= 3
        {
            return classic
        }
        for i in top.prefix(3).indices {
            if Task.isCancelled { return Answer() }
            let h = top[i]
            // Both searches picked this passage independently, so the checks can be more lenient.
            let agreed = classic.certain && h.id == classic.hits.first?.id
            guard h.score >= best.score - 0.065 || agreed else { continue }
            if check.supports(h, agreement: agreed) {
                top.remove(at: i)
                top.insert(h, at: 0)
                return Answer(hits: top, certain: true, supportedCount: 1)
            }
        }
        return Answer(hits: top, supportedCount: 0)
    }
}
