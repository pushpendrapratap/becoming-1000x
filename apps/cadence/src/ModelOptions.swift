import FoundationModels

/// Settings for every Apple Intelligence request. "Greedy" picks the likeliest word each time,
/// so the same input gives the same result. Also compiled into the study helper.
extension GenerationOptions {
    static func greedy(limit: Int) -> GenerationOptions {
        // macOS 27 renamed this argument. See LocalExaminer.Failure for the version check.
        #if canImport(FoundationModels, _version: 2)
        GenerationOptions(samplingMode: .greedy, maximumResponseTokens: limit)
        #else
        GenerationOptions(sampling: .greedy, maximumResponseTokens: limit)
        #endif
    }
}
