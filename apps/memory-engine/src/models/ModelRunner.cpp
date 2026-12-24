// Runs the two packaged ONNX models on the CPU, through ONNX Runtime's C++ API.
// Tokenizing and interpreting the numbers happens in Models.swift.
#include "ModelRunner.h"

#include <onnxruntime_cxx_api.h>

#include <algorithm>
#include <memory>
#include <mutex>
#include <vector>

int runLocalModel(const char *file, int isReader, const int64_t *tokens, int count, float *output) {
    try {
        if (count < 2 || count > 512 || (isReader != 0 && isReader != 1)) return 0;
        // One call at a time. Each model is loaded on first use and then kept.
        static std::mutex mutex;
        std::lock_guard<std::mutex> lock(mutex);
        static Ort::Env env(ORT_LOGGING_LEVEL_FATAL, "LocalReader");
        static std::unique_ptr<Ort::Session> sessions[2];
        auto &session = sessions[isReader];
        if (!session) {
            env.DisableTelemetryEvents();
            Ort::SessionOptions opts;
            opts.SetIntraOpNumThreads(3).SetInterOpNumThreads(1).DisableMemPattern().DisableCpuMemArena();
            // Idle threads sleep instead of spinning, so a search does not keep the CPU busy afterwards.
            opts.AddConfigEntry("session.intra_op.allow_spinning", "0");
            session = std::make_unique<Ort::Session>(env, file, opts);
        }

        int64_t shape[] = {1, count};
        std::vector<int64_t> mask(count, 1), types(count, 0);
        auto mem = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
        auto tensor = [&](int64_t *data) {
            return Ort::Value::CreateTensor<int64_t>(mem, data, count, shape, 2);
        };
        Ort::Value inputs[] = {tensor(const_cast<int64_t *>(tokens)), tensor(mask.data()),
                               tensor(types.data())};
        const char *names[] = {"input_ids", "attention_mask", "token_type_ids"};
        const char *outputs[] = {isReader ? "start_logits" : "last_hidden_state", "end_logits"};

        // The embedding model takes all three inputs, the reader only the first two.
        auto inputCount = session->GetInputCount();
        if (inputCount < 2 || inputCount > 3) return 0;
        auto values = session->Run(Ort::RunOptions{nullptr}, names, inputs, inputCount, outputs,
                                   isReader ? 2 : 1);
        for (auto &value : values) {
            auto info = value.GetTensorTypeAndShapeInfo();
            if (info.GetElementType() != ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT ||
                info.GetElementCount() != (isReader ? count : count * 384))
                return 0;
            output = std::copy_n(value.GetTensorData<float>(), isReader ? count : 384, output);
        }
        return 1;
    } catch (...) {
        return 0;
    }
}
