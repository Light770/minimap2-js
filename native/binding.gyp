{
  "targets": [
    {
      "target_name": "minimap2_napi",
      "include_dirs": [
        "../vendor/minimap2",
        ".",
        "<!@(node -p \"require('../node_modules/node-addon-api').include\")"
      ],
      "sources": [
        "../vendor/minimap2/align.c",
        "../vendor/minimap2/bseq.c",
        "../vendor/minimap2/esterr.c",
        "../vendor/minimap2/format.c",
        "../vendor/minimap2/hit.c",
        "../vendor/minimap2/index.c",
        "../vendor/minimap2/jump.c",
        "../vendor/minimap2/kalloc.c",
        "../vendor/minimap2/lchain.c",
        "../vendor/minimap2/map.c",
        "../vendor/minimap2/misc.c",
        "../vendor/minimap2/options.c",
        "../vendor/minimap2/pe.c",
        "../vendor/minimap2/sdust.c",
        "../vendor/minimap2/seed.c",
        "../vendor/minimap2/sketch.c",
        "../vendor/minimap2/splitidx.c",
        "../vendor/minimap2/ksw2_extd2_sse.c",
        "../vendor/minimap2/ksw2_exts2_sse.c",
        "../vendor/minimap2/ksw2_extz2_sse.c",
        "../vendor/minimap2/ksw2_ll_sse.c",
        "mm_bridge.c",
        "napi_addon.cc"
      ],
      "defines": [
        "HAVE_KALLOC",
        "NAPI_CPP_EXCEPTIONS"
      ],
      "cflags!": ["-fno-exceptions"],
      "cflags_cc!": ["-fno-exceptions"],
      "conditions": [
        ["OS=='win'", {
          "sources": [
            "compat/kthread_win32.c"
          ],
          "defines": [
            "WIN32",
            "__SSE2__",
            "__SSE4_1__",
            "_CRT_SECURE_NO_WARNINGS",
            "_CRT_NONSTDC_NO_DEPRECATE",
            "fileno=_fileno",
            "strdup=_strdup"
          ],
          "msvs_settings": {
            "VCCLCompilerTool": {
              "Optimization": 2,
              "ExceptionHandling": 1,
              "DisableSpecificWarnings": ["4244", "4267", "4018", "4996"]
            }
          }
        }],
        ["OS=='linux'", {
          "sources": [
            "../vendor/minimap2/kthread.c"
          ],
          "libraries": ["-lz", "-lpthread", "-lm"],
          "cflags": ["-O3"],
          "cflags_cc": ["-O3", "-fexceptions"],
          "conditions": [
            ["target_arch=='arm64'", {
              "include_dirs": ["../vendor/minimap2/sse2neon"],
              "defines": ["KSW_SSE2_ONLY", "__SSE2__"],
              "cflags": ["-O3", "-ftree-vectorize"]
            }, {
              "cflags": ["-O3", "-msse4.1"]
            }]
          ]
        }],
        ["OS=='mac'", {
          "sources": [
            "../vendor/minimap2/kthread.c"
          ],
          "libraries": ["-lz", "-lpthread", "-lm"],
          "xcode_settings": {
            "GCC_ENABLE_CPP_EXCEPTIONS": "YES",
            "CLANG_CXX_LIBRARY": "libc++",
            "MACOSX_DEPLOYMENT_TARGET": "11.0",
            "OTHER_CFLAGS": ["-O3"]
          },
          "conditions": [
            ["target_arch=='arm64'", {
              "include_dirs": ["../vendor/minimap2/sse2neon"],
              "defines": ["KSW_SSE2_ONLY", "__SSE2__"],
              "xcode_settings": {
                "OTHER_CFLAGS": ["-O3", "-ftree-vectorize"]
              }
            }, {
              "xcode_settings": {
                "OTHER_CFLAGS": ["-O3", "-msse4.1"]
              }
            }]
          ]
        }]
      ]
    }
  ]
}

