// The rules behind the "Checked" mode: reasons to doubt that a quote answers a question. Asks
// the reader model which words of the quote would be the answer (the "span"), then compares
// the type of value, the point in time and the role with what the question asks for.
// ValueBinding.swift adds the checks for "right value, wrong subject".
//
// `mismatch()` is the entry point. Every rule returns a sentence that the app shows to the
// user. The mode was accepted on the condition that it withdraws no correct answer, so in
// doubt a rule must stay silent.
import Foundation

struct CheckedRules {
    let question: String
    /// The quote without its leading date stamp.
    let text: String

    // Keep the clause around the proposed span. A time, unit or name in a
    // separate clause may describe a different event in the same passage.
    func clause(for span: String) -> String {
        let clauses = text.replacingOccurrences(
            of:
                #"[;!?\n]|[.]\s+|,\s+(?:and |but |while |with |whereas |then |compared with |compared to |versus |against |up from |down from )|\s+(?:but|and|then)\s+(?=expect|deliver|receiv|arriv|order|ship|sent|submit|approv|clos|finish|return|depart|renew|expir)"#,
            with: "\n", options: [.regularExpression, .caseInsensitive]
        ).lines
        let containing = clauses.filter { $0.contains(span) }
        return containing.count == 1 ? containing[0] : text
    }

    // Patterns that recognize a type of value.
    static let number =
        #"\d|\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|half|quarter|dozen|twice|once|none|free)\b"#
    static let calendar =
        #"\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|yesterday|tomorrow|today|tonight|(?:next|last|this) (?:week|month|year|day))\b|\d+[./-]\d+[./-]\d+"#
    static let clock =
        #"\b\d{1,2}[:.]\d{2}|\b\d{1,2}\s*(a\.?m|p\.?m|h|hours|utc)\b|\b(am|pm|noon|midnight|morning|night|evening|afternoon|o.clock|dawn|dusk|sunrise|sunset|utc|half past|quarter past)\b"#
    static let duration =
        #"\b(seconds?|minutes?|hours?|days?|weeks?|months?|years?|nights?|shifts?|ms|secs?|mins?|hrs?)\b"#
    static let length =
        #"\b(mm|cm|m|km|ft|inches|inch|feet|foot|yards?|miles?|(?:milli|centi|kilo)?met(?:re|er)s?)\b"#
    static let money =
        #"[$€£¥₹]|\b(dollars?|cents?|euros?|pounds?|rupees?|usd|eur|gbp|cash|free|costs?|paid|price|fee|charged)\b"#

    // Only trigger a measure check for a requested value, not for a measure
    // mentioned incidentally in a question about another fact.
    enum Measure { case clock, date, distance, quantity, duration, count, price, rate, unknown }
    /// The type of value the question asks for. `unknown` if none.
    func requested(_ q: String) -> Measure {
        if q.matches(#"^(at )?(what|which) (exact )?(time|hour)\b"#) { return .clock }
        if q.matches(#"^(on |by |until )?(what|which) (exact )?(date|day|calendar day)\b"#) {
            return .date
        }
        if q.matches(
            #"^(how (tall|wide|deep|thick|far)|what (distance|length|height|depth|width|diameter))\b"#)
        {
            return .distance
        }
        if q.matches(#"^(what|which) (percentage|percent|proportion|fraction)\b"#) { return .rate }
        if q.hasPrefix("how many ") { return .count }
        if q.hasPrefix("how long ") { return .duration }
        if !q.matches(
            #"^(what|which|how much|how heavy|how hot|how cold|how fast|how high|how big|how large)\b"#)
        {
            return .unknown
        }
        if q.matches(
            #"^how much\b.*\b(pay|paid|costs?|price|charge|refund|revenue|income|profit|fee|money|rent|spend|spent|budget)\b|^what (price|fee|cost|salary)\b"#
        ) {
            return .price
        }
        let focus = q.replacingOccurrences(
            of: #"^(what|which) (was|is|were|are) (the |our |its )?"#, with: "",
            options: .regularExpression
        )
        .replacingOccurrences(
            of: #" (did|do|does|was|were|is|are|for|of|on|at|in|from|with|by)\b.*"#, with: "",
            options: .regularExpression)
        if focus.matches(
            #"\b(thickness|diameter|width|height|depth|length|distance|radius|circumference)\b"#)
        {
            return .distance
        }
        if focus.matches(
            #"\b(strength|pressure|temperature|voltage|wattage|speed|frequency|weight|mass|volume|capacity|concentration|quantity|amount|total|measurement|dose|duration|altitude|tolerance|mileage|average|minimum|maximum)\b"#
        ) {
            return .quantity
        }
        return .unknown
    }

    // Distinct steps on one timeline often share participants and objects.
    // A date attached to another step is not evidence for the one requested.
    static let stages: [[String]] = [
        [
            #"order\w*|purchas\w*|bought|buy"#, #"ship\w*|dispatch\w*|sent|despatch\w*"#,
            #"arriv\w*|deliver\w*|receiv\w*|collected|picked up"#,
        ],
        [#"book\w*|reserv\w*|schedul\w*"#, #"happen\w*|took place|take place|held|occur\w*"#],
        [#"renew\w*|issu\w*|granted"#, #"expir\w*|runs? out|end\w*"#],
        [#"open\w*|start\w*|began|begin\w*"#, #"clos\w*|ended|finish\w*|stop\w*"#],
        [#"depart\w*|left|leav\w*"#, #"arriv\w*|landed|return\w*"#],
        [
            #"submit\w*|appl\w*|propos\w*|request\w*"#, #"approv\w*|authori[sz]\w*|accept\w*|grant\w*"#,
        ],
    ]

    func differentStage(_ q: String, _ context: String) -> Bool {
        for group in Self.stages {
            let wanted = group.filter { q.matches("\\b(" + $0 + ")\\b") }
            guard wanted.count == 1, !context.matches("\\b(" + wanted[0] + ")\\b") else { continue }
            if group.contains(where: { context.matches("\\b(" + $0 + ")\\b") }) { return true }
        }
        return false
    }

    // Look for explicit contradictions between the requested fact and the
    // relation that actually owns the span. Missing vocabulary alone is weak.
    private func incompatible(_ span: String, _ local: String, _ q: String) -> String? {
        guard !span.isEmpty else { return nil }
        let split = text.components(separatedBy: span)
        let suffix = split.count == 2 ? String(split[1].prefix(80)) : ""
        let prefix = split.count == 2 ? String(split[0].suffix(80)) : ""
        let count = span.matches(Self.number)
        if count && q.hasPrefix("how many ")
            && !q.matches(#"\b(times|per|every|each|a day|a week)\b"#)
        {
            // Some readers select just the number, leaving its unit outside.
            let unit =
                (span + suffix).norm.split(separator: " ").drop(while: {
                    String($0).matches(Self.number)
                }).first.map(String.init) ?? ""
            let dimension =
                #"\b(minutes?|hours?|seconds?|days?|months?|weeks?|years?|millimetres?|dollars?|euros?|kilograms?|kilometres?|litres?|meters?|percent)\b"#
            if unit.matches(dimension) && !q.matches(dimension) && !q.contains(" worth ") {
                return "The number has a different unit from the count you asked for."
            }
            if !q.matches(Self.duration)
                && prefix.matches(
                    #"\bfrom \d+ (minutes?|hours?|seconds?|days?|months?|weeks?|years?) to\s*$"#)
            {
                return "This number describes a change in duration."
            }
        }
        if count && q.matches(#"\b(nominal|specified|required|target|standard)\b"#)
            && suffix.matches(
                #"^\s*(?:[a-z]{1,5}|%)?\s*(?:above|below|over|under|off|short of|more than|less than)\s+(?:the )?(nominal|specified|required|target|standard)\b"#
            )
            && !q.matches(#"\b(difference|deviation|off|over|under|above|below|exceed|short)\b"#)
        {
            return "This is a difference from the target. I couldn’t verify the target itself."
        }
        if q.matches(#"^(?:by|until) (what|which) (date|day)\b"#)
            && !text.matches(
                #"\b(must|before|until|due|expires?|deadline|by|within|through|ends?|last day|no later|no sooner)\b"#
            )
            && text.matches(#"\bon \d+\b"#)
        {
            return "The passage dates an event without establishing a deadline."
        }
        if q.matches(#"^(on )?(what|which) (exact )?(date|calendar day)\b"#)
            && span.matches(Self.calendar)
            && !span.matches(#"\d|\b(yesterday|today|tomorrow|next|last)\b"#)
            && !local.matches(
                #"\b\d{1,2}(?:st|nd|rd|th)? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|(?:ary|ch|il|ay|ne|ly|ust|ber) \d{1,2}\b"#
            )
            && local.matches(#"\b(during|through|in)\b"#)
        {
            return "I found a period but couldn’t verify a specific date."
        }
        if q.matches(
            #"^what (?:is |was )?(?:the )?(?:total |net |gross |annual |monthly )?(?:revenue|income|earnings|salary|budget|profit|price|fee|rent|cost)\b"#
        )
            && count && !local.matches(Self.money) && suffix.matches(#"^\s+[a-z]+(?:\s+[a-z]+)?s\b"#)
            && !local.matches(
                #"\b(currency|yen|francs?|crowns?|revenue|income|earnings|salary|budget|profit|rent|cost|rates?)\b"#
            )
        {
            return "I couldn’t verify that this count represents money."
        }
        if q.matches(#"\b(storage capacity|disk space|file size|memory capacity|memory usage)\b"#)
            && count
            && !text.matches(
                #"\b(bytes?|bits?|(?:[kmgtp]i?|kilo|mega|giga|tera)(?:b|bytes?|bits?)|capacity|size|space|memory)\b|\d[kmgtp]i?b\b"#
            )
        {
            return "I found a number but couldn’t verify a storage measurement."
        }
        // Avoid guessing the identity of a participant from another named
        // person who reported, delayed, inspected or described their work.
        let role =
            #"\b(operator|employee|inspector|pilot|member|technician|engineer|manager|consultant|contractor|driver|supervisor|volunteer|reviewer|worker|coordinator|author|scientist|mechanic|director|officer|designer|artist|buyer|seller|individual|person|participant|specialist|assistant|owner|supplier|manufacturer|coach|judge|editor|organizer|founder|researcher|doctor|nurse|witness|chair|staff|student|leader|teacher|architect|builder|programmer|auditor|representative|donor)s?\b"#
        if q.matches(#"^(which |what (?:is |was )?(?:the )?(?:full )?name of |who )"#)
            && q.matches(role)
        {
            if count
                && (!span.contains(where: { $0.isLetter }) || span.matches(Self.calendar)
                    || span.matches(#"^\d+\s+(to|out of)\s+\d+$"#))
            {
                return "This figure or date doesn’t identify the participant."
            }
            let asked = q.split(separator: " ").map(String.init).filter { $0.matches(role) }
            let acted = suffix.norm.split(separator: " ").first.map(String.init) ?? ""
            if acted.matches(
                #"^(reported|postponed|held|cancelled|delayed|recorded|described|requested|asked|noticed|announced|rejected|criticized|discovered|ordered|scheduled|hired|paid|found|contacted|thanked|told|said|noted|called|wrote|emailed|informed|arranged|approved|refused|accepted|confirmed|recommended|assigned|invited|replaced|blamed|supervised)$"#
            )
                && !tokens(q).map(stem).contains(stem(acted))
                && !asked.contains(where: { prefix.norm.hasSuffix($0) })
                && !q.matches(#"\b(replac\w*|hired|paid|assign\w*|by whom|responsible|in charge)\b"#)
                && (text.norm.contains("because ") || text.contains(", and ") || text.contains(", but "))
            {
                return
                    "I found a participant in a related action, but couldn’t verify the requested role."
            }
        }
        if q.matches(
            #"^(what|which) (?:technical |specific |underlying )?(fault|cause|defect|problem|error|issue) (?:caused|led|made|triggered|resulted)"#
        )
            && prefix.matches(
                #"\b(?:lost|damaged|destroyed|affected|result|outcome|consequence|impact) (?:was|were|included) (?:the )?$"#
            )
        {
            return "This identifies a consequence without establishing the cause."
        }
        return nil
    }

    /// The first reason to doubt the quote, or nil.
    func mismatch() -> String? {
        let q = question.norm
        let p = text.norm
        let fact = q.matches(
            #"^(how (many|much|long|often|far|wide|deep|thick|tall)|when|who|whose|what|which|where|at what|on what|by what|until what)\b"#
        )
        guard fact else { return nil }
        let value = requested(q)
        let stemmed = Set(tokens(q).map(stem))
        let shared = stemmed.intersection(Set(tokens(p).map(stem))).count
        let anchored = shared >= 2 && 2 * shared >= stemmed.count
        let asksForState = q.matches(
            #"\b(original|originally|previous|prior|initial|requested|applied|planned|approved|actual|first|second|third|fourth|last|former|new|old)\b"#
        )
        // Apply exact qualifier checks to a near-literal question, not to a vague
        // paraphrase such as "what made us drop the old approach?"
        let eventTime = value == .date || value == .clock || q.hasPrefix("when ")
        let now = q.matches(#"\b(now|currently|at present|today|current|this year)\b"#)
        if value == .unknown && !asksForState && !anchored && !now && !eventTime { return nil }
        let reading =
            value == .unknown && !eventTime && !asksForState && !anchored
            ? nil : Models.read(Models.encode(question, maxCount: 101), text)
        let span = reading?.span ?? ""
        if let issue = ValueBinding(question, text, span).problem() { return issue }
        let local = span.isEmpty ? text : clause(for: span)
        if let issue = incompatible(span, local, q) { return issue }
        let evidence = local.norm
        let numeric = span.matches(Self.number)
        let literalNumber = local.matches(Self.number)
        let hasClock = local.matches(Self.clock)
        let hasDate = local.matches(Self.calendar)
        let timeUnit = local.matches(Self.duration)
        let lengthUnit = local.matches(Self.length)
        let amount = local.matches(Self.money)
        let asksValue = value != .unknown
        let wrongUnit = "The value in the passage measures something else."
        if eventTime && !question.contains(",") && differentStage(q, evidence) {
            return "The passage dates another step in the process."
        }
        if now
            && evidence.matches(
                #"\b(previously|formerly|used to|last (year|quarter|month|week|season)|yesterday|prior to)\b"#
            ) && !evidence.matches(#"\b(now|today|current\w*|this year|still)\b"#)
        {
            return "I found an earlier record but couldn’t verify the current state."
        }
        let physical = local.matches(
            #"\b(psi|kg|g|grams?|kilograms?|tons?|tonnes?|ounces?|lbs?|ml|litres?|liters?|gallons?|degrees?|volts?|watts?|kilowatts?|hertz|hz|kwh|rpm|mph|percent)\b|%|°"#
        )
        let requestedDuration = q.matches(
            #"^how many (seconds?|minutes?|hours?|days?|weeks?|months?|years?|nights?)\b"#)
        let unitOnly =
            !timeUnit && !lengthUnit
            && !local.matches(#"\b(from|until|between|through|overnight|all night|to|ago)\b"#)
        if requestedDuration && !timeUnit && !hasDate && !hasClock
            && (amount || physical || lengthUnit)
        {
            return wrongUnit
        }
        if value == .quantity && numeric
            && q.matches(
                #"\b(weight|mass|temperature|pressure|strength|speed|voltage|frequency|height|distance|concentration)\b"#
            ) && !physical && !lengthUnit
            && (span.matches(Self.duration) || span.matches(Self.calendar) || span.matches(Self.money))
        {
            return wrongUnit
        }
        if value == .price && q.matches(#"\b(paid|pay|spent|spend|received)\b"#)
            && evidence.matches(#"\b(promis\w*|pledge\w*|budget\w*|requested|estimated|quoted)\b"#)
            && !evidence.matches(#"\b(paid|spent|received|transferred|payment)\b"#)
        {
            return "A planned amount doesn’t establish an actual payment."
        }
        switch value {
        case .clock:
            if !hasClock && !span.matches(#"\b\d{3,4}\b"#)
                && !local.matches(
                    #"\bat (one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b"#)
            {
                return "I couldn’t find a time of day for the event in the question."
            }
        case .date:
            if !hasDate && (timeUnit || hasClock || physical || amount) && !local.matches(#"\b\d{4}\b"#) {
                return "I couldn’t link the requested date to this event."
            }
        case .distance:
            if !lengthUnit && (!literalNumber || timeUnit || amount || hasDate || !numeric) {
                return "I couldn’t match a length or distance to the requested measurement."
            }
        case .quantity:
            if !literalNumber
                || (!span.isEmpty && !numeric && !local.matches(#"\d+\s*(?:°|%|[a-z]{1,4}\b)"#))
            {
                return "I couldn’t find the requested measurement in this passage."
            }
        case .price:
            if !amount && (timeUnit || hasDate || lengthUnit || !literalNumber) {
                return "I couldn’t link the requested payment to a monetary amount."
            }
        case .rate:
            if !local.matches(
                #"%|\b(percent|per cent|out of|in every|third|quarter|half|fraction)\b|\d+/\d+"#)
            {
                return "A count alone doesn’t establish a proportion."
            }
        case .duration:
            if unitOnly && (hasDate || amount || hasClock || physical) { return wrongUnit }
        case .count:
            let unit = String(q.split(separator: " ").dropFirst(2).first ?? "")
            if !unit.matches(Self.duration) && !unit.matches(Self.length) && !unit.matches(Self.money)
                && (span.matches(Self.duration) || span.matches(Self.length) || span.matches(#"[%$€£]"#))
            {
                return wrongUnit
            }
        case .unknown: break
        }

        if asksForState && (anchored || asksValue) {
            if q.matches(
                #"\b(requested|applied for|asked for|sought|proposed|quoted|bid|estimated|budgeted)\b"#)
                && evidence.matches(
                    #"\b(confirm\w*|received|awarded|approved|paid|spent|actual|final|delivered|granted)\b"#
                )
                && !evidence.matches(
                    #"\b(request\w*|appl\w*|ask\w*|sought|propos\w*|quot\w*|bid|estimat\w*|budget\w*)\b"#)
            {
                return "The recorded outcome doesn’t establish what was requested or planned."
            }
            if q.matches(#"\b(original|originally|previous|former|initial|prior)\b"#)
                && evidence.matches(
                    #"\b(replac\w*|new|revised|updated|now|instead|switched|rebuilt|repaired|remade|current\w*)\b|\bre\w+ed\b.*\b(after|when|once)\b.*\b(original|old|previous|former)\b"#
                ) && !evidence.matches(#"\b(from|previously|formerly|used to|originally|initially)\b"#)
            {
                return "This looks like a later change. I couldn’t verify the earlier state."
            }
            let ordinals = [
                ("first", "one|1|1st"), ("second", "two|2|2nd"), ("third", "three|3|3rd"),
                ("fourth", "four|4|4th"),
            ]
            if asksValue {
                for (word, aliases) in ordinals where q.matches("\\b" + word + "\\b") {
                    let others = ordinals.filter { $0.0 != word }.map { $0.0 + "|" + $0.1 }.joined(
                        separator: "|")
                    let nouns =
                        q.components(separatedBy: " " + word + " ").last?.split(separator: " ").prefix(3)
                        ?? []
                    for term in nouns where term.count >= 3 && !stopWords.contains(String(term)) {
                        let name = NSRegularExpression.escapedPattern(for: String(term))
                        if evidence.matches(
                            "\\b(" + word + " " + name + "|" + name + " (" + aliases + "))\\b")
                        {
                            continue
                        }
                        if evidence.matches(
                            "\\b((" + others + ") " + name + "|" + name + " (" + others + "))\\b")
                        {
                            return "The number appears to belong to a different occurrence."
                        }
                    }
                }
            }
        }
        if anchored {
            for (lhs, rhs) in [
                ("upper", "lower"), ("north", "south"), ("east", "west"), ("indoor", "outdoor"),
                ("left", "right"), ("morning", "evening"), ("inbound", "outbound"),
                ("production", "staging"), ("adult", "child"),
            ] {
                for (wanted, other) in [(lhs, rhs), (rhs, lhs)] {
                    if tokens(q).contains(wanted) && !tokens(q).contains(other) && tokens(p).contains(other)
                        && !tokens(p).contains(wanted)
                    {
                        return "The passage refers to a different subject or setting."
                    }
                }
            }
        }
        return nil
    }
}
