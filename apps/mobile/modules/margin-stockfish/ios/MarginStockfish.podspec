net_name = File.read(File.join(__dir__, 'stockfish/src/evaluate.h'))[/#define EvalFileDefaultName "(nn-[0-9a-f]{12}\.nnue)"/, 1]

Pod::Spec.new do |s|
  s.name           = 'MarginStockfish'
  s.version        = '19.0.0'
  s.summary        = 'Stockfish 19 running in-process as a UCI engine for Margin'
  s.description    = 'Expo module that embeds the official Stockfish 19 source and its default NNUE net, runs the UCI loop on a dedicated thread and exposes a raw UCI transport to JS.'
  s.license        = { :type => 'GPL-3.0-or-later', :file => 'stockfish/Copying.txt' }
  s.author         = 'Margin (module); the Stockfish developers (engine, see stockfish/AUTHORS)'
  s.homepage       = 'https://github.com/official-stockfish/Stockfish'
  s.platforms      = { :ios => '26.0' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Stockfish headers are deliberately NOT listed: they are found through their
  # relative #includes, so names like memory.h/types.h/thread.h never land in a
  # header search path where they could shadow system headers.
  s.source_files = [
    'MarginStockfishModule.swift',
    'MSFEngine.{h,mm}',
    'EngineHost.cpp',
    'stockfish/src/**/*.cpp',
  ]
  s.exclude_files = [
    'stockfish/src/main.cpp',          # main() replaced by EngineHost.cpp
    'stockfish/src/universal/**/*',    # fat-binary helpers for the desktop Makefile
  ]
  s.public_header_files = 'MSFEngine.h'
  s.preserve_paths = ['EngineHost.hpp', 'stockfish/**/*']

  # Flags mirror `make build ARCH=apple-silicon COMP=clang` (src/Makefile, sf_19):
  #   -std=c++17 -fno-exceptions -DNDEBUG -O3 -funroll-loops -DIS_64BIT -DUSE_POPCNT
  #   -DUSE_NEON=8 -march=armv8.2-a+dotprod -DUSE_NEON_DOTPROD -DARCH=apple-silicon
  #   -Xclang -mllvm -Xclang -inline-threshold=500
  # Not mirrored: -flto=full (see README) and -mdynamic-no-pic (executables only).
  # x86_64 (Intel simulator only) gets a portable build without SIMD.
  # Arch-specific values go through MSF_* variables: CocoaPods does not merge
  # its own generated settings into `[arch=...]`-conditional keys.
  # The net is committed in stockfish/nets/; this phase verifies its SHA-256 and
  # downloads it only if it is missing or invalid (e.g. an un-pulled Git LFS
  # pointer). CocoaPods never runs prepare_command for local (:path) pods.
  s.script_phase = {
    :name => 'Ensure Stockfish NNUE net',
    :script => '"${PODS_TARGET_SRCROOT}/../scripts/ensure-net.sh"',
    :execution_position => :before_compile,
    :input_files => ['${PODS_TARGET_SRCROOT}/stockfish/src/evaluate.h'],
    :output_files => ["${PODS_TARGET_SRCROOT}/stockfish/nets/#{net_name}"],
  }

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17',
    'CLANG_CXX_LIBRARY' => 'libc++',
    'GCC_ENABLE_CPP_EXCEPTIONS' => 'NO',
    'GCC_OPTIMIZATION_LEVEL' => '3',
    'USE_HEADERMAP' => 'NO',
    'MSF_ARCH_DEFINES' => 'ARCH=general-64',
    'MSF_ARCH_DEFINES[arch=arm64]' => 'USE_POPCNT USE_NEON=8 USE_NEON_DOTPROD ARCH=apple-silicon',
    'MSF_ARCH_CFLAGS' => '',
    'MSF_ARCH_CFLAGS[arch=arm64]' => '-march=armv8.2-a+dotprod',
    'GCC_PREPROCESSOR_DEFINITIONS' => '$(inherited) NDEBUG IS_64BIT MARGIN_NO_SHM MARGIN_THREAD_CONTEXT $(MSF_ARCH_DEFINES)',
    'OTHER_CPLUSPLUSFLAGS' => '$(inherited) -funroll-loops -Xclang -mllvm -Xclang -inline-threshold=500 $(MSF_ARCH_CFLAGS)',
    # nnue/network.cpp embeds the net with incbin (`.incbin "nn-….nnue"`);
    # clang's integrated assembler resolves that file through the -I paths.
    'HEADER_SEARCH_PATHS' => '$(inherited) "${PODS_TARGET_SRCROOT}/stockfish/nets"',
  }
end
