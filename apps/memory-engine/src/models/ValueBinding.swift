// Checks that a value in a quote belongs to the thing asked about. "The main pump runs at 40
// psi and the backup at 25" contains two pressures, and only one is the right answer.
// Part of the "Checked" mode, called from CheckedRules.swift.
import Foundation

struct ValueBinding {
    /// The quote, and the words in it that the reader model chose as the answer.
    let text: String
    let span: String
    /// Question and quote in normalized form (see String.norm).
    let q: String
    let p: String
    /// The thing asked for: "oil pressure" in "what was the oil pressure on Monday".
    let focus: String
    /// Word stems of the question, and those that also appear in the quote.
    let subject: Set<String>
    let shared: Set<String>

    init(_ question: String, _ text: String, _ span: String) {
        self.text = text
        self.span = span
        q = question.norm
        p = text.norm
        let phrase = q.replacingOccurrences(
            of:
                #"^(?:at |on |in |by )?(?:what|which|whose|how many|how much) (?:(?:was|were|is|are) )?(?:the |our |its )?"#,
            with: "", options: .regularExpression)
        focus =
            phrase.replacingOccurrences(
                of:
                    #"\b(was|were|did|do|does|has|had|will|would|is|are|on|for|from|in|of|to|at|by|with)\b.*"#,
                with: "", options: .regularExpression
            ).trim
        subject = Set(tokens(q).map(stem))
        shared = subject.intersection(Set(tokens(p).map(stem)))
    }
    private static let timeWords =
        #"\b(hours?|hrs?|minutes?|mins?|seconds?|secs?|days?|weeks?|months?|years?|nights?|decades?|centuries|overnight|daily|weekly|monthly|annually)\b"#
    private static let measurement =
        #"\b(level|pressure|strength|weight|mass|concentration|temperature|speed|density|flow|voltage|current|wattage|power|thickness|diameter|volume|rating|depth|humidity|frequency|distance|capacity|age|height|width|length|reading|measurement|size|cost|rent|fee|price|amount|total|percentage|rate|count|number|value)\b"#
    private static let numeric =
        #"\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|hundred|thousand|million|dozen)\b"#
    /// Opposites. Entries belong together in pairs: 0 and 1, 2 and 3 and so on, so always add
    /// two at a time.
    private static let alternate = [
        ["main", "primary", "principal"], ["secondary", "standby", "reserve", "backup", "spare"],
        ["lower", "bottom", "base"], ["upper", "top", "summit"],
        ["entry", "entrance", "inlet", "inflow", "incoming"], ["exit", "outlet", "outflow", "outgoing"],
        ["upstream"], ["downstream"],
        ["inside", "indoor", "interior"], ["outside", "outdoor", "exterior"],
        ["original", "previous", "old"], ["replacement", "new"],
        ["minimum", "smallest", "shortest"], ["maximum", "largest", "longest"],
    ]

    // Is the answer next to a different subject on the other side of a
    // replacement or contrast? Don't infer the owner when the span repeats.
    private func crossedBoundary() -> Bool {
        guard !span.isEmpty, text.components(separatedBy: span).count == 2 else { return false }
        let parts = text.replacingOccurrences(
            of:
                #"\b(?:was|were|is|are|been) replaced (?:with|by)\b|,\s*(?:whereas|while|but|so|instead|rather than)\b|[;!?]\s+"#,
            with: "\n", options: [.caseInsensitive, .regularExpression]
        ).lines
        guard parts.count > 1, let local = parts.first(where: { $0.contains(span) }) else {
            return false
        }
        let localWords = Set(tokens(local).map(stem))
        let absent = shared.subtracting(localWords)
        // Isolate the direct subject. Qualifiers on a date or a relative
        // clause can refer to the other item in this same comparison.
        let direct = q.replacingOccurrences(
            of: #"^.*?\b(?:was|were|did|does|is|are)\s+"#, with: "", options: .regularExpression
        )
        .replacingOccurrences(
            of: #"\b(?:that|which|who|during|when|after|before|while|on|at)\b.*"#, with: "",
            options: .regularExpression)
        let words = direct.split(separator: " ").map { stem(String($0)) }
        // Require an intact noun group, not a single token carried across clauses.
        for (first, second) in zip(words, words.dropFirst())
        where absent.contains(first) && absent.contains(second) {
            if parts.contains(where: { !$0.contains(span) && $0.norm.contains(first + " " + second) })
                && (localWords.intersection(Set(tokens(direct).map(stem))).isEmpty
                    || localWords.intersection(subject).isSubset(of: Set(tokens(focus).map(stem))))
            {
                return true
            }
        }
        return false
    }

    /// The first reason to doubt the value, as a sentence for the user, or nil.
    func problem() -> String? {
        guard !span.isEmpty else { return nil }
        let number = span.matches(Self.numeric)
        let literal = shared.count >= 2 && shared.count * 3 >= subject.count
        let measure = focus.matches(Self.measurement)
        let direct = q.matches(
            #"^(?:what|which|how many|how much|how long|when|on what|at what|how far|how high)\b"#)
        guard direct else { return nil }
        if q.hasPrefix("how long ")
            && span.matches(
                #"[$€£¥₹]|\b(dollars?|euros?|rupees?|kilograms?|kg|watts?|percent|litres?|liters?)\b"#)
            && !span.matches(Self.timeWords) && !text.matches(Self.timeWords)
        {
            return "The selected figure isn’t a length or duration."
        }
        if q.matches(#"^(what|which)\b"#) && focus.matches(#"\b(age|lifespan|duration|tenure)\b"#)
            && span.matches(#"\b(metres?|meters?|cm|mm|kg|km|litres?|liters?|dollars?|percent)\b"#)
            && !text.matches(Self.timeWords)
        {
            return "The quoted measurement doesn’t give an age or duration."
        }
        guard literal else { return nil }
        if number && q.matches(#"^(what|which) "#)
            && focus.matches(
                #"\b(name|title|person|author|company|supplier|manufacturer|brand|venue|contractor|colour|color)$"#
            ) && span.matches(#"^\s*[\d,.% ]+\s*$"#) && !p.contains(focus)
        {
            return "A number in this passage doesn’t identify the requested item."
        }
        guard number || measure || q.hasPrefix("when ") else { return nil }
        let questionTerms = tokens(q)
        let evidenceTerms = tokens(p)
        for i in Self.alternate.indices {
            let left = Self.alternate[i]
            let right = Self.alternate[i ^ 1]  // the other half of the pair
            if !questionTerms.isDisjoint(with: left) && questionTerms.isDisjoint(with: right)
                && evidenceTerms.isDisjoint(with: left) && !evidenceTerms.isDisjoint(with: right)
                && !q.matches(#"\b(than|instead|compare|over|difference|between)\b"#)
            {
                return "The value appears to describe a different item or condition."
            }
        }
        if (measure || number)
            && !q.matches(#"\b(replac\w*|changed|switch\w*|instead|after|moved)\b"#)
            && crossedBoundary()
        {
            return "The value and the requested subject appear in different parts of the comparison."
        }
        let earlier = q.matches(
            #"\b(before|originally|previously|formerly|at first|initially|original|prior to|when .{0,30}first)\b"#
        )
        if earlier
            && p.matches(
                #"\b(now|currently|new|increased to|risen to|rose to|climbed to|dropped to|reduced to|changed to|updated to|moved to|raised to|lowered to)\b"#
            )
            && !p.matches(#"\b(from|previously|originally|initially|used to|formerly|before|until)\b"#)
            && !q.matches(#"^how long before|before (?:we|they|i|you|it)\b"#)
        {
            return "I found a later value but couldn’t verify the earlier one."
        }
        if measure && q.matches(#"^(what|which) "#) {
            let ignore = Set(
                "exact average actual total recorded measured current final initial new old peak highest lowest maximum minimum operating monthly annual yearly daily weekly target estimated allowed required reported normal typical per unit"
                    .split(separator: " ").map(String.init))
            let attributes = tokens(focus).filter {
                !ignore.contains($0) && !$0.matches(Self.measurement)
            }
            let unmatched = attributes.filter { w in
                !evidenceTerms.contains(where: { $0.hasPrefix(stem(w)) || w.hasPrefix(stem($0)) })
            }
            // A measured substance or physical property must be supported by the
            // subject or the unit. A nearby count alone cannot establish either.
            if !unmatched.isEmpty
                && focus.matches(
                    #"\b(concentration|strength|pressure|density|temperature|humidity|level|rating|voltage|wattage|weight|speed|diameter|thickness|width)\b"#
                )
                && !unmatched.allSatisfy({
                    $0.matches(
                        #"^(air|water|room|outside|ambient|overall|dry|wet|storage|rated|electric|electrical)$"#
                    )
                })
            {
                return "I couldn’t link the requested property to the quoted measurement."
            }
            if focus.matches(
                #"\b(strength|pressure|voltage|wattage|humidity|temperature|density|concentration|diameter|thickness|height|weight|speed)\b"#
            )
                && !text.matches(
                    #"\d+(?:[.,]\d+)?\s*(?:%|°|[A-Z]{1,5}\b|milli\w+|kilo\w+|met\w+|lit\w+|deg\w+|volts?|watts?|pounds?|ounces?|gram\w*|feet|inch\w*|miles?|bars?|knots?|per\b)|\b(percent|degrees?|psi|rpm|mph|pascal\w*)\b"#
                ) && tokens(focus).intersection(evidenceTerms).isEmpty
            {
                return "The passage doesn’t connect a value to the requested measurement."
            }
        }
        return nil
    }
}
