// Decides whether a passage found by meaning really answers the question. Used by
// SemanticSearch.swift. Two steps:
//   compatible  cheap word rules: does the passage mention the names and the type of value?
//   supports    also asks the RoBERTa reader for the exact answer words in the passage, then
//               checks that those words fit the question and that the reader is sure enough
//
// The numbers compared with `margin` and `cosine` were tuned on tests/questions. They are not
// probabilities. After a change run ./test.sh full.
import Foundation

struct SemanticSupport {
    let raw: String
    /// The question in normalized form (see String.norm).
    let q: String
    /// Stems of the meaningful words in the question.
    let words: Set<String>
    /// The question as reader tokens.
    let pieces: [Models.Piece]

    init(_ question: String) {
        raw = question
        q = question.norm
        words = Set(tokens(question).map(stem))
        pieces = Models.encode(question, maxCount: 101)
    }

    /// False if the passage cannot be an answer, whatever the models say.
    func compatible(_ hit: Hit) -> Bool {
        let t = hit.part.textWithoutStamp
        let p = t.norm
        if t.trim.hasSuffix("?")
            || p.matches(
                #"\b(unknown|undetermined|tbd|not recorded|unspecified|unconfirmed|not yet known)\b"#)
        {
            return false
        }
        // Every name, number and capital letter in the question must appear in the passage.
        for part in raw.split(whereSeparator: { !$0.isLetter && !$0.isNumber }).dropFirst() {
            let name = String(part)
            if name == "I" { continue }
            if name.count == 1 && name.first!.isUppercase {
                if !t.split(whereSeparator: { !$0.isLetter && !$0.isNumber }).contains(part) {
                    return false
                }
            } else if name.contains(where: \.isNumber)
                || (name.first!.isUppercase && !stopWords.contains(name.lowercased()))
            {
                if !p.split(separator: " ").contains(Substring(name.lowercased())) { return false }
            }
        }
        if hit.part.kind == "Proposal"
            && !q.matches(#"\b(propos\w*|suggest\w*|idea\w*|consider\w*|plan\w*|might)\b"#)
        {
            return false
        }
        if q.matches(#"\b(did not|was not|is not|never|except|excluding)\b"#)
            && !p.matches(#"\b(not|never|except|excluding)\b"#)
        {
            return false
        }
        if q.hasPrefix("how long before ") && p.contains("after") && !p.contains("before")
            && !q.matches(#"^how long before \w+ing\b"#)
        {
            return false
        }
        if q.hasPrefix("how long after ") && p.contains("before") && !p.contains("after") {
            return false
        }
        // Preserve distinctions that a span predictor frequently overlooks.
        for key in [
            #"brand|manufacturer|vendor|supplier"#, #"version|revision|release number"#,
            #"deposit|down payment"#, #"target\w*|aim\w*|goal\w*|quota\w*"#,
            #"charg\w*|recharg\w*"#, #"salary|wages?|payroll"#,
            #"refund\w*|reimburs\w*"#, #"deadline|due|by|no later than"#,
            #"budget\w*|allocat\w*"#, #"audit\w*|inspect\w*"#,
        ] {
            let pattern = "\\b(" + key + ")\\b"
            if q.matches(pattern) && !p.matches(pattern)
                && !(key.hasPrefix("deadline") && !q.matches(#"\b(deadline|due)\b"#))
            {
                return false
            }
        }
        if q.matches(#"\b(cost|price|pay|paid|expense|fee|expensive)\b"#)
            && !t.matches(#"\$|€|£|\b(free|dollars?|euros?|usd|gbp|costs?|price|fee|paid)\b"#)
        {
            return false
        }
        if q.matches(#"^(when|what (date|day|time)|which (date|day|month|year))\b"#)
            && !raw.contains(",")
            && !t.matches(
                #"\d|\b(mon|tue|wed|thu|fri|sat|sun)\w*day\b|\b(before|after|once|until|when|by|during|yesterday|tomorrow|today|next|last|spring|summer|autumn|fall|winter|nightly|daily|weekly|monthly|noon|midnight)\b"#
            )
        {
            return false
        }
        if q.matches(#"^(what|which)\b.*\btime\b"#) && !q.contains("how much time")
            && !t.matches(
                #"\b\d{1,2}[:.]\d\d|\b(am|pm|noon|midnight|morning|night|evening|afternoon|o.clock|dawn|dusk|utc)\b"#
            )
        {
            return false
        }
        if q.matches(#"\b(total|number of|how many|count)\b"#)
            && !q.matches(#"\b(percent|rate|percentage)\b"#)
        {
            let percentage = #"\b\d+(?:[.,]\d+)?\s*(%|percent\b)"#
            if t.matches(percentage)
                && !t.replacingOccurrences(of: percentage, with: "", options: .regularExpression).matches(
                    #"\d"#)
            {
                return false
            }
        }
        if q.hasPrefix("how many "), let noun = q.split(separator: " ").dropFirst(2).first {
            let measures =
                #"(?i)\b\d+(?:[.,]\d+)?\s*(ml|kg|km|hz|kwh|mb|gb|cm|mm|lbs?|liters?|litres?|gallons?|minutes?|hours?|days?|seconds?|weeks?|months?|percent|dollars?)\b"#
            if t.matches(measures)
                && !String(noun).matches(
                    #"^(ml|kg|km|hz|kwh|mb|gb|cm|mm|lbs?|liters?|litres?|gallons?|minutes?|hours?|days?|seconds?|weeks?|months?|dollars?)$"#
                )
                && !t.replacingOccurrences(of: measures, with: "", options: .regularExpression).matches(
                    #"\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen)\b"#)
            {
                return false
            }
        }
        return true
    }

    /// `agreement` is true if Classic offered the same passage on its own.
    func supports(_ h: Hit, agreement: Bool) -> Bool {
        guard compatible(h), let r = Models.read(pieces, h.part.textWithoutStamp) else { return false }
        let p = h.part.text.norm
        let span = r.span
        let subjects = words.subtracting([
            "s", "sometime", "still", "need", "much", "many", "long", "time", "use", "again", "first",
        ])
        // Few shared words means a paraphrase. Then the wording proves little either way and the
        // decision rests on the models.
        let shared = subjects.intersection(Set(h.part.terms.map(stem))).count
        let lowOverlap = shared * 3 < subjects.count

        // A nearly literal question with a missing qualifier is risky even when
        // the reader is confident. Compare the requested role, time and measure.
        let facts = Set(h.part.terms.map(stem))
        let missing = subjects.subtracting(facts)
        if q.matches(#"^(what|which|who|where|when)\b"#) && !agreement {
            for context in [
                "before prior previously formerly until", "after since following once",
                "now current currently latest",
            ] {
                let group = Set(context.split(separator: " ").map(String.init))
                if !tokens(q).isDisjoint(with: group) && h.part.terms.isDisjoint(with: group) {
                    return false
                }
            }
        }
        if shared >= 2 && !lowOverlap {
            if q.matches(#"^(who|whose)\b"#), !agreement, !missing.isEmpty { return false }
            if q.hasPrefix("which "), let focus = q.split(separator: " ").dropFirst().first,
                !stopWords.contains(String(focus)), missing.contains(stem(String(focus)))
            {
                return false
            }
        }
        if q.matches(
            #"\b(reading|value|measurement|rate|percentage|percent|level|temperature|weight|height|pressure|speed|frequency|distance|depth)\b"#
        ),
            q.matches(#"^(what|which|how much|how many)\b"#),
            !span.matches(
                #"\d|\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand)\b"#),
            !q.matches(#"\b(strategy|technique|approach|method|material|book|tip|habit)\b"#)
        {
            return false
        }
        if q.matches(#"^(who|whose)\b"#) {
            guard span.first?.isUppercase == true, span.count < 65,
                !span.matches(
                    #"^(the |a |an |we |monday|tuesday|wednesday|thursday|friday|saturday|sunday)"#)
            else { return false }
        }
        if q.matches(#"\b(colou?r|hue)\b"#)
            && !span.matches(
                #"\b(black|white|gray|grey|red|orange|yellow|green|blue|purple|pink|brown|gold|silver|teal|navy|violet)\b"#
            ) && !p.matches(#"\bcolou?r\b"#)
        {
            return false
        }
        if q.matches(#"^(how (many|much|long|far|old|heavy|high|fast)|what percentage)\b"#) {
            guard
                span.matches(
                    #"\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half|few|dozen|hours?|weeks?|days?|months?|years?|free)\b"#
                )
            else { return false }
        }
        if q.matches(#"^(why|what caused|what was the reason)\b"#)
            && !p.matches(
                #"\b(because|since|due|caus\w*|from|reason|so|as|led|made|to|after|result\w*)\b"#)
            && r.margin < 5
        {
            return false
        }
        if q.hasPrefix("how many "), let noun = q.split(separator: " ").dropFirst(2).first,
            !p.contains(stem(String(noun))), r.margin < 6
        {
            return false
        }

        // The words fit. From here on it depends on how sure the models are.
        // An answer that only repeats words of the question is no answer.
        if h.cosine < 0.45 || r.span.norm.isEmpty || (" " + q + " ").contains(" " + span.norm + " ") {
            return false
        }
        if agreement && r.margin > 0 { return true }
        if q.matches(#"^(who|whose|when|how many|how much|how long|where)\b"#) && !lowOverlap
            && !agreement
        {
            return r.margin >= 4
        }
        if lowOverlap || (q.hasPrefix("why ") && p.matches(#"\b(because|since|so that|due to)\b"#)) {
            // A strong semantic match can resolve a paraphrase even with little
            // literal overlap. Require the reader to select a compact answer.
            guard span.count < 120 else { return false }
            if h.cosine >= 0.50 && r.margin > 0 { return true }
            // Conversational phrasing can hide an otherwise stable answer. Accept a
            // second reading only for the same span and a positive contextual margin.
            guard r.margin > -2.5,
                let retry = Models.read(
                    Models.encode("According to the passage, " + raw.lowercased()), h.part.textWithoutStamp)
            else { return false }
            return retry.margin > 0 && (r.margin > 0 || h.cosine >= 0.55)
                && tokens(retry.span) == tokens(r.span) && !tokens(r.span).isEmpty
        }
        return r.margin >= 2.6
    }
}
