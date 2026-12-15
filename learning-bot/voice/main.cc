#include <algorithm>
#include <array>
#include <codecvt>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <locale>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

#include <nlohmann/json.hpp>
#include <onnxruntime_cxx_api.h>
#include "sherpa-onnx/c-api/c-api.h"

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

using Json = nlohmann::json;

void recognize() {
  SherpaOnnxOnlineRecognizerConfig config{};
  config.feat_config.sample_rate = 16000;
  config.feat_config.feature_dim = 80;
  config.model_config.transducer.encoder = "encoder.onnx";
  config.model_config.transducer.decoder = "decoder.onnx";
  config.model_config.transducer.joiner = "joiner.onnx";
  config.model_config.tokens = "tokens.txt";
  config.model_config.provider = "cpu";
  config.model_config.num_threads = 2;
  config.model_config.model_type = "zipformer";
  config.decoding_method = "greedy_search";
  SherpaOnnxVadModelConfig vad_config{};
  vad_config.sample_rate = 16000;
  vad_config.num_threads = 1;
  vad_config.provider = "cpu";
  vad_config.silero_vad.model = "silero.onnx";
  vad_config.silero_vad.threshold = 0.5f;
  vad_config.silero_vad.min_silence_duration = 0.6f;
  vad_config.silero_vad.min_speech_duration = 0.2f;
  vad_config.silero_vad.max_speech_duration = 14.0f;
  vad_config.silero_vad.window_size = 512;
  std::unique_ptr<const SherpaOnnxOnlineRecognizer, decltype(&SherpaOnnxDestroyOnlineRecognizer)>
      recognizer(SherpaOnnxCreateOnlineRecognizer(&config), SherpaOnnxDestroyOnlineRecognizer);
  std::unique_ptr<const SherpaOnnxVoiceActivityDetector, decltype(&SherpaOnnxDestroyVoiceActivityDetector)>
      vad(SherpaOnnxCreateVoiceActivityDetector(&vad_config, 16), SherpaOnnxDestroyVoiceActivityDetector);
  if (!recognizer || !vad) throw std::runtime_error("Unable to load voice input");
  std::unique_ptr<const SherpaOnnxOnlineStream, decltype(&SherpaOnnxDestroyOnlineStream)>
      stream(SherpaOnnxCreateOnlineStream(recognizer.get()), SherpaOnnxDestroyOnlineStream);
  if (!stream) throw std::runtime_error("Unable to open voice stream");
  std::cout << "ready\n" << std::flush;
  std::array<float, 2560> samples{};
  int total = 0;
  while (true) {
    const bool received = !!std::cin.read(reinterpret_cast<char*>(samples.data()), sizeof(samples));
    if (received) {
      total += samples.size();
      SherpaOnnxVoiceActivityDetectorAcceptWaveform(vad.get(), samples.data(), samples.size());
      SherpaOnnxOnlineStreamAcceptWaveform(stream.get(), 16000, samples.data(), samples.size());
    }
    const bool done = !received || !SherpaOnnxVoiceActivityDetectorEmpty(vad.get()) || total >= 16000 * 14;
    if (done) {
      const std::array<float, 4800> tail{};
      SherpaOnnxOnlineStreamAcceptWaveform(stream.get(), 16000, tail.data(), tail.size());
      SherpaOnnxOnlineStreamInputFinished(stream.get());
    }
    while (SherpaOnnxIsOnlineStreamReady(recognizer.get(), stream.get()))
      SherpaOnnxDecodeOnlineStream(recognizer.get(), stream.get());
    if (!done) {
      std::cout << "+\n" << std::flush;
      continue;
    }
    std::unique_ptr<const SherpaOnnxOnlineRecognizerResult, decltype(&SherpaOnnxDestroyOnlineRecognizerResult)>
        result(SherpaOnnxGetOnlineStreamResult(recognizer.get(), stream.get()), SherpaOnnxDestroyOnlineRecognizerResult);
    std::cout << '=' << (result ? result->text : "") << '\n' << std::flush;
    return;
  }
}

class Synth {
  Ort::Env env{ORT_LOGGING_LEVEL_WARNING, "Pocket Bot"};
  Ort::SessionOptions options;
  Ort::Session g2p{nullptr};
  Ort::Session kokoro{nullptr};
  Ort::MemoryInfo memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
  std::wstring_convert<std::codecvt_utf8<char32_t>, char32_t> utf;
  Json dict;
  std::u32string graphemes, phonemes;
  std::vector<float> styles = std::vector<float>(510 * 256);

  std::u32string pronounce(const std::string& word) {
    for (auto table : {"gold", "silver"}) {
      auto found = dict[table].find(word);
      if (found != dict[table].end() && found->is_string())
        return utf.from_bytes(found->get<std::string>());
    }
    const auto spelling = utf.from_bytes(word);
    if (spelling.empty() || spelling.size() > 60) return {};
    const auto eos = dict["eos_id"].get<int64_t>();
    std::vector<int64_t> in{dict["bos_id"].get<int64_t>()};
    for (char32_t c : spelling) {
      const auto pos = graphemes.find(c);
      in.push_back(pos == std::u32string::npos ? dict["unknown_id"].get<int64_t>() : pos);
    }
    in.push_back(eos);
    std::vector<int64_t> out{dict["start_id"].get<int64_t>()};
    const std::array<int64_t, 2> source_shape{1, static_cast<int64_t>(in.size())};
    const char* inputs[] = {"input_ids", "decoder_input_ids"};
    Ort::AllocatorWithDefaultOptions allocator;
    const auto output_name = g2p.GetOutputNameAllocated(0, allocator);
    const char* output = output_name.get();
    std::u32string result;
    for (int step = 0; step < dict["max_steps"].get<int>(); ++step) {
      const std::array<int64_t, 2> target_shape{1, static_cast<int64_t>(out.size())};
      std::array<Ort::Value, 2> tensors{
          Ort::Value::CreateTensor<int64_t>(memory, in.data(), in.size(), source_shape.data(), 2),
          Ort::Value::CreateTensor<int64_t>(memory, out.data(), out.size(), target_shape.data(), 2)};
      auto values = g2p.Run(Ort::RunOptions{nullptr}, inputs, tensors.data(), 2, &output, 1);
      auto shape = values[0].GetTensorTypeAndShapeInfo().GetShape();
      const auto classes = shape.back();
      const auto* logits = values[0].GetTensorData<float>() + (shape[1] - 1) * classes;
      const auto next = std::max_element(logits, logits + classes) - logits;
      if (next == eos) break;
      if (next >= 4 && static_cast<size_t>(next) < phonemes.size()) result.push_back(phonemes[next]);
      out.push_back(next);
    }
    return result;
  }

  void write_audio(std::vector<int64_t> ids) {
    if (ids.empty()) return;
    const size_t style = std::min(ids.size(), static_cast<size_t>(509)) * 256;
    ids.insert(ids.begin(), 0);
    ids.push_back(0);
    const std::array<int64_t, 2> token_shape{1, static_cast<int64_t>(ids.size())};
    const std::array<int64_t, 2> style_shape{1, 256};
    const int64_t one = 1;
    float speed = 1.f;
    const char* inputs[] = {"input_ids", "style", "speed"};
    Ort::AllocatorWithDefaultOptions allocator;
    const auto output_name = kokoro.GetOutputNameAllocated(0, allocator);
    const char* output = output_name.get();
    std::array<Ort::Value, 3> tensors{
        Ort::Value::CreateTensor<int64_t>(memory, ids.data(), ids.size(), token_shape.data(), 2),
        Ort::Value::CreateTensor<float>(memory, styles.data() + style, 256, style_shape.data(), 2),
        Ort::Value::CreateTensor<float>(memory, &speed, 1, &one, 1)};
    auto values = kokoro.Run(Ort::RunOptions{nullptr}, inputs, tensors.data(), 3, &output, 1);
    std::cout.write(reinterpret_cast<const char*>(values[0].GetTensorData<float>()),
                    values[0].GetTensorTypeAndShapeInfo().GetElementCount() * sizeof(float));
  }

 public:
  Synth() {
    options.SetIntraOpNumThreads(3);
#ifdef _WIN32
    g2p = Ort::Session(env, L"misaki.onnx", options);
    kokoro = Ort::Session(env, L"kokoro.onnx", options);
#else
    g2p = Ort::Session(env, "misaki.onnx", options);
    kokoro = Ort::Session(env, "kokoro.onnx", options);
#endif
    std::ifstream("misaki.json") >> dict;
    graphemes = utf.from_bytes(dict["graphemes"].get<std::string>());
    phonemes = utf.from_bytes(dict["phonemes"].get<std::string>());
    if (!std::ifstream("voice.bin", std::ios::binary)
             .read(reinterpret_cast<char*>(styles.data()), styles.size() * sizeof(float)))
      throw std::runtime_error("Unable to load voice style");
  }

  void say(const std::string& text) {
    auto chars = utf.from_bytes(text);
    std::string word;
    std::vector<int64_t> ids;
    auto append = [&](const std::u32string& marks) {
      for (char32_t c : marks) {
        auto found = dict["kokoro_vocab"].find(utf.to_bytes(c));
        if (found != dict["kokoro_vocab"].end()) ids.push_back(found->get<int64_t>());
      }
    };
    auto flush = [&] {
      if (word.empty()) return;
      append(pronounce(word));
      word.clear();
    };
    const std::array<std::string, 10> digits{
        "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"};
    for (char32_t c : chars) {
      if ((c >= U'a' && c <= U'z') || (c >= U'A' && c <= U'Z') || c == U'\'' || c == U'’') {
        word += c == U'’' ? '\'' : static_cast<char>(c >= U'A' && c <= U'Z' ? c + 32 : c);
        continue;
      }
      flush();
      if (c >= U'0' && c <= U'9') {
        append(pronounce(digits[c - U'0']));
        append(U" ");
      } else {
        append(std::u32string(1, c == U'\n' ? U' ' : c));
      }
      if (ids.size() >= 300 || (ids.size() >= 60 && (c == U'.' || c == U'?' || c == U'!'))) {
        write_audio(std::move(ids));
        ids.clear();
      }
    }
    flush();
    write_audio(std::move(ids));
  }
};

int main(int argc, char** argv) {
#ifdef _WIN32
  _setmode(_fileno(stdin), _O_BINARY);
  _setmode(_fileno(stdout), _O_BINARY);
#endif
  try {
    if (argc == 2 && std::string(argv[1]) == "asr") {
      recognize();
    } else if (argc == 2 && std::string(argv[1]) == "tts") {
      const std::string input((std::istreambuf_iterator<char>(std::cin)), {});
      Synth{}.say(input);
    } else {
      return 2;
    }
    return 0;
  } catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
  }
}
