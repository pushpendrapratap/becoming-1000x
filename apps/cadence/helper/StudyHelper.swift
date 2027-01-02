import Foundation
import FoundationModels
import Vision

/// A separate small program, because import_pdf.py needs two macOS features Python cannot reach:
///   study-helper scan.png   print the text found in an image (Vision OCR)
///   study-helper < request  print what Apple Intelligence writes, as JSON
/// pipeline/model_questions.py makes the request, so its wording can change without compiling.
/// Exits with status 2 when Apple Intelligence is unavailable.
@main struct Study {
    static func main() async {
        do {
            if CommandLine.arguments.count > 1 {
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .fast
                request.usesLanguageCorrection = true
                try VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1])).perform([
                    request
                ])
                for row in request.results ?? [] { print(row.topCandidates(1).first?.string ?? "") }
                return
            }
            guard SystemLanguageModel.default.isAvailable else { exit(2) }
            let request = try JSONDecoder().decode(
                Request.self, from: FileHandle.standardInput.readDataToEndOfFile())
            let reply = DynamicGenerationSchema(
                name: "Challenge",
                properties: try request.fields.map { field in
                    let guides = try field.pattern.map { [GenerationGuide.pattern(try Regex($0))] }
                    return .init(
                        name: field.name, description: field.text,
                        schema: .init(type: String.self, guides: guides ?? []))
                })
            let session = LanguageModelSession(instructions: request.instructions)
            let written = try await session.respond(
                to: request.prompt, schema: try GenerationSchema(root: reply, dependencies: []),
                options: .greedy(limit: request.limit))
            print(written.content.jsonString)
        } catch {
            FileHandle.standardError.write(Data(String(describing: error).utf8))
            exit(1)
        }
    }
}

/// What pipeline/model_questions.py sends.
struct Request: Decodable {
    struct Field: Decodable {
        let name: String
        let text: String  // what the model should write in it
        let pattern: String?  // a regular expression that the model is held to
    }
    let instructions: String
    let prompt: String
    let fields: [Field]  // the parts of the reply, in the order in which they are written
    let limit: Int  // of the reply, in tokens
}
