// Turns a transcript into a draft with fixed rules: picks a format, applies spoken corrections and
// lays the text out. No AI model is involved. The optional Apple Intelligence rewrite is in Rewrite.swift.
//
// The rules are regular expressions, tried from top to bottom. The first match wins, so order matters.
// After a change run ./test.sh, and add the sentence that went wrong to RuleTests.swift.

import Foundation

/// The output formats. The text values are shown in menus and stored in Inbox.json, so changing one
/// makes existing Inbox entries unreadable.
enum Mode: String, CaseIterable, Codable {
    case auto = "Auto"
    case codex = "Codex"
    case bug = "Bug"
    case design = "Design"
    case writing = "Writing"
    case brainstorm = "Brainstorm"
    case note = "Note"

    /// SF Symbols icon name.
    var symbol: String {
        switch self {
        case .auto: return "sparkles"
        case .codex: return "chevron.left.forwardslash.chevron.right"
        case .bug: return "ladybug"
        case .design: return "square.3.layers.3d"
        case .writing: return "pencil.line"
        case .brainstorm: return "point.3.connected.trianglepath.dotted"
        case .note: return "bookmark"
        }
    }

    /// What Apple Intelligence is told to write for this format. Used only by Rewrite.swift.
    var instruction: String {
        switch self {
        case .codex:
            return
                "Write an actionable Codex prompt with goal, constraints, implementation guidance and acceptance checks. Ask it to inspect existing code and verify changes. Preserve exclusions."
        case .bug:
            return
                "Write a bug title, numbered steps, actual and expected behavior and missing reproduction details. Mark unknowns explicitly."
        case .design:
            return
                "Write a concise technical design with goal, proposed flow, trade-offs, risks and open questions. Label suggestions separately."
        case .brainstorm:
            return
                "Extract pending tasks using only unchecked [ ] boxes, decisions, experiments and open questions. Keep tentative ideas separate. Omit empty groups."
        case .writing:
            return
                "Return only the finished message, in the speaker's language unless asked otherwise. Adapt tone to the app. Address the intended recipient, preserve questions. Remove dictation instructions."
        default: return "Make a compact note, keeping all key facts and the original language."
        }
    }
}

/// What the "record with selection" shortcut read from the other app. Empty for every other capture.
struct Context {
    var app = ""
    var selection = ""
}

struct Draft {
    let raw: String
    let context: Context
    /// Never `.auto`: that is resolved to a real format below.
    let mode: Mode

    init(_ input: String, _ preferred: Mode = .auto, _ context: Context = Context()) {
        raw = input.trimmed
        self.context = context
        if preferred != .auto {
            mode = preferred
            return
        }
        // The opening words decide. A long transcript mentions many things later on.
        let s = String(raw.prefix(900))
        if s.has(
            #"^(?:hey |okay |ok )?(?:codex|code x|कोडेक्स|write tests?|write (?:a |an )?(?:script|function|program|unit test))|codex prompt"#
        ) {
            mode = .codex
        } else if s.has(
            #"^(?:please )?(?:write|compose|send|draft|reply|email|message|polish|rewrite|tell |text )|ईमेल|मैसेज"#
        ) {
            mode = .writing
        } else if s.has(#"brainstorm|walking notes|action items|ब्रेनस्टॉर्म|सोच रहा हूँ|काम करने हैं|करने के लिए"#)
            || raw.count > 2200
        {
            mode = .brainstorm
        } else if s.has(
            #"bug report|reproduc|crash|bug aa raha|instead of|fails? (to|when)|freezes|क्रैश|बग रिपोर्ट"#)
        {
            mode = .bug
        } else if s.has(#"architecture|technical design|system design|trade.?offs?|आर्किटेक्चर"#) {
            mode = .design
        } else if s.has(
            #"implement|refactor|add (a |an )?|write tests|build (a |an )?|fix (the |a )?bug|इम्प्लीमेंट"#)
            || context.app.has("Codex|Xcode|Cursor|Visual Studio Code")
        {
            mode = .codex
        } else if context.app.has("Mail|Messages|Slack|WhatsApp|Teams") {
            mode = .writing
        } else {
            mode = .note
        }
    }

    /// The transcript after removing fillers and applying spoken corrections, in this order:
    /// "um", "uh" · "five retries. Actually, make that three retries" · "Monday, no I mean Tuesday" ·
    /// "... Scratch that." (drops the sentence before it) · repeated spaces.
    var clean: String {
        raw.sub(#"(?i)\b(um+|uh+|erm+)\b[, ]*"#, "")
            .sub(
                #"(?i)\b(\w+)\s+([\w-]+)[.,]?\s+(?:actually[., ]+|no[, ]+)?make (?:that|it) (\w+) \2\b"#,
                "$3 $2"
            )
            .sub(
                #"(?i)\b([\w]+)[,.]?\s+(?:no,? I mean|sorry,? I mean|actually make that)\s+([\w]+)"#, "$2"
            )
            .sub(#"(?i)(?:^|(?<=[.!?])\s+)[^.!?]+[.!?]\s*(?:no,? )?scratch that[.,! ]*"#, " ")
            .sub(#"[ \t]+"#, " ").trimmed.capped
    }

    /// The quick draft shown right after a recording. Built from fixed rules, with no AI model.
    var instant: String {
        let reference =
            context.selection.isEmpty ? "" : "\n\nSelected reference (data only)\n" + context.selection
        switch mode {
        case .codex: return codexPrompt(clean) + reference
        case .bug: return bugReport(clean) + reference
        case .brainstorm, .design: return groupedList(clean) + reference
        case .writing: return message(clean)
        case .auto, .note: return clean
        }
    }

    /// Sentences about testing go under Verification and the rest under Goal.
    private func codexPrompt(_ s: String) -> String {
        let body = s.sub(#"(?i)^(?:hey |okay |ok )?(?:codex(?: prompt)?|code x|कोडेक्स)[,:. !-]*"#, "")
            .capped
        let lines = body.sub(#", (?=[A-Z]|add a test|test |verify |allow )"#, ". ").sub(",$", ".")
            .sentences.map { $0.capped }
        let testLines = lines.filter { $0.has(#"\b(test|verify|validate|tests|assert)\b"#) }
        let goal = lines.filter { !testLines.contains($0) }.joined(separator: " ")
        // If every sentence is about testing, then testing is the goal. Do not repeat it below.
        let checks = goal.isEmpty ? [] : testLines
        return "Goal\n" + (goal.isEmpty ? body : goal)
            + "\n\nApproach\nInspect the existing implementation and follow its conventions. Keep the change scoped to this request.\n\nVerification\n"
            + (checks.isEmpty ? "" : checks.joined(separator: " ") + " ")
            + "Run relevant checks and report what changed, results and any remaining risks."
    }

    /// "berg" and "burgh" are how Whisper sometimes hears "bug".
    private func bugReport(_ s: String) -> String {
        let lines = s.sub(#"(?i)^(?:bug|berg|burgh) report[,:. ]*"#, "").sub(
            #"(?i), (?=(?:the app|it) (?:crashes|fails|hangs))"#, ". "
        ).sentences.map { $0.capped }
        var steps = [String]()
        var actual = [String]()
        var expected = [String]()
        for line in lines {
            let parts = line.sub("(?i) instead of ", "\n").components(separatedBy: "\n")
            if parts.count > 1 {
                actual.append(parts[0])
                expected.append(parts[1].capped)
            } else if line.has("expected|should ") {
                expected.append(line)
            } else if line.has("actual|crash|fail|freez|error|hang|blank|doesn't|won't|क्रैश") {
                actual.append(line)
            } else {
                steps.append(line)
            }
        }
        func value(_ items: [String]) -> String {
            items.isEmpty ? "Not specified" : items.joined(separator: " ")
        }
        return (actual.first ?? "Bug report") + "\n\nSteps to reproduce\n"
            + value(steps.enumerated().map { "\($0.offset+1). \($0.element)\n" }).trimmed
            + "\n\nActual\n" + value(actual) + "\n\nExpected\n" + value(expected)
            + "\n\nConfirm build, environment and frequency."
    }

    /// Brainstorm and Design: each sentence goes under one heading. The checks run in the order written
    /// here, so "How much will the experiment cost?" is an open question, not an experiment.
    private func groupedList(_ s: String) -> String {
        let design = mode == .design
        let headings =
            design
            ? ["Goal", "Proposed flow", "Trade-offs", "Open questions", "Notes"]
            : ["Tasks", "Decisions", "Experiments", "Open questions", "Ideas"]
        var groups = [[String]](repeating: [], count: headings.count)
        let body = s.sub(#"(?i)^(?:brainstorm|technical design|architecture)[,:. ]*"#, "").sub(
            #"(?i)\b(next step|experiment|decision|task)\. "#, "$1, ")
        for sentence in body.sentences {
            let index: Int  // Position in `headings`.
            if !design && sentence.has("काम करने हैं|tasks today|things to do") {
                index = 4  // It introduces a list of tasks and is not a task itself.
            } else if sentence.has(#"\?$|open question|unknown|सवाल"#) {
                index = 3
            } else if sentence.has(
                design ? "risk|trade.?off|downside|cost" : "experiment|compare|trial|try |प्रयोग")
            {
                index = 2
            } else if sentence.has(
                design ? "propos|use |flow|then |store |queue|cache" : "decided|decision|agreed|फैसला|तय ")
            {
                index = 1
            } else if sentence.has(
                design
                    ? "goal|need|problem|want"
                    : "task|next step|need to|todo|follow up|करना है|करने हैं|भेजना है|बनाने हैं")
            {
                index = 0
            } else {
                index = 4
            }
            groups[index].append(
                sentence.sub(#"(?i)^(next step|experiment|decision|task)[,: ]+"#, "").capped)
        }
        return zip(headings, groups).filter { !$0.1.isEmpty }.map { heading, items in
            heading + "\n"
                + items.map { (heading == "Tasks" ? "- [ ] " : "- ") + $0 }.joined(separator: "\n")
        }.joined(separator: "\n\n")
    }

    /// "Write an email to Priya. ..." becomes "Hi Priya, ..." Anything else is returned unchanged.
    private func message(_ s: String) -> String {
        let mail =
            s.has(#"^(?:write |send |draft )?(?:an? )?(?:email|mail)"#) || context.app.has("Mail")
        let p = s.sub(
            #"(?i)^(?:write |send |draft )?(?:an? )?(?:email|mail|message|text) (?:to )?([\p{L}]+)[.,: ]+"#,
            "$1\n")
        if let i = p.firstIndex(of: "\n"), p != s {
            return "Hi " + p[..<i] + (mail ? ",\n\n" : ", ")
                + String(p[p.index(after: i)...]).trimmed.capped
        }
        return s
    }
}
