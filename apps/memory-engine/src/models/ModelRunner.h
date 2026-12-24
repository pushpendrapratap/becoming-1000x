// The C interface between Swift (Models.swift) and the C++ ONNX Runtime API.
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
// Runs one of the two packaged models on `count` (2...512) tokens. Returns 1 on success, 0 on any failure.
//   isReader 0: sentence embedding model. Writes 384 floats, the vector of the first ([CLS]) token.
//   isReader 1: question-answering model. Writes 2 * count floats: start scores, then end scores.
int runLocalModel(const char *file, int isReader, const int64_t *tokens, int count, float *output);
#ifdef __cplusplus
}
#endif
