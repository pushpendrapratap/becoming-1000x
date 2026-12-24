import Foundation

/// A command-line door to WorkspaceStore for tests/storage.test.js.
/// Usage: storage-cli FOLDER OPERATION, with the value on standard input.
@main struct StorageCLI {
    static func main() throws {
        let store = WorkspaceStore(folder: URL(fileURLWithPath: CommandLine.arguments[1]))
        let value = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
        guard let answer = try store.answer(CommandLine.arguments[2], value) else {
            fatalError("Not a storage operation: " + CommandLine.arguments[2])
        }
        print(answer, terminator: "")
    }
}
