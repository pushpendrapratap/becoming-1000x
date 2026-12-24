# whisper.cpp, prebuilt

The speech recognition library, version 1.8.5, for Apple silicon (macOS 11 or later). About 3 MB. It is committed so that
building the app needs no other tools or downloads.

| Folder | Source |
| --- | --- |
| `lib/` | The six libraries in the Python package [pywhispercpp](https://pypi.org/project/pywhispercpp/) 1.5.1, file `pywhispercpp-1.5.1-cp312-cp312-macosx_11_0_arm64.whl`, folder `pywhispercpp/.dylibs`. Python itself is not used. |
| `include/` | `whisper.h` and the four `ggml` headers it needs, from [whisper.cpp v1.8.5](https://github.com/ggml-org/whisper.cpp/tree/v1.8.5) |
| `LICENSE` | MIT license of whisper.cpp |
| `../OpenAI-LICENSE` | MIT license of the Whisper models, from [openai/whisper](https://github.com/openai/whisper/blob/main/LICENSE) |

Five libraries are unchanged. In `libwhisper` only the *install name* was changed, from a path on the package's build
machine to `@rpath/...`. The app then finds it in its own `Contents/Frameworks` folder.

## Update it

Only needed for a bug fix or a new model format. Libraries and headers must be from the same version.

1. Download the new `macosx_11_0_arm64` wheel from the package's PyPI page. A wheel is a zip file: `unzip NAME.whl`.
2. Replace the files in `lib/` with those in `pywhispercpp/.dylibs/`.
3. Set the install name again. Changing a library breaks its signature, so sign it too:

   ```sh
   cd lib
   install_name_tool -id @rpath/libwhisper.1.8.5.dylib libwhisper.1.8.5.dylib   # use the new version number
   codesign --force --sign - libwhisper.1.8.5.dylib
   ```

4. The [pywhispercpp repository](https://github.com/absadiki/pywhispercpp) contains whisper.cpp as a Git submodule. Take `include/whisper.h` and `ggml/include/ggml.h`, `ggml-cpu.h`,
   `ggml-backend.h` and `ggml-alloc.h` from the exact commit it points to, and put them in `include/`.
5. Run `./build.sh && ./test.sh long` in `apps/voice-to-work`. A wrong header can compile and still crash or produce
   nonsense, so do not skip the long test. Then change the version numbers in this file.
