// Entry point of the test program. test.sh builds it from the real search code (without
// the window) and calls it several times, because some checks need a fresh process.
//
//   memory-tests <scratch folder> rules               small made-up notes, one rule each
//   memory-tests <scratch folder> vectors <sizes...>  index, reload, rename, delete, forget
//   memory-tests <scratch folder> lifecycle <phase>   the same library across relaunches
//   memory-tests <scratch folder> score <questions>   write one verdict line per question
//
// The current folder must be apps/memory-engine. Nothing here opens the personal library.
import Foundation

let scratch = URL(fileURLWithPath: CommandLine.arguments[1])
let arguments = Array(CommandLine.arguments.dropFirst(3))
switch CommandLine.arguments[2] {
case "rules": ruleChecks()
case "vectors": try vectorChecks(sizes: arguments.compactMap(Int.init))
case "lifecycle": try lifecycleChecks(phase: arguments[0])
case "score": try score(QuestionSet(file: URL(fileURLWithPath: arguments[0])))
default: fatalError("Unknown test. See tests/main.swift")
}
finishChecks()
