#!/bin/bash
# Everything the recipe needs from elsewhere (about 40 GB). EAR=/some/folder bash get.sh
set -e; HERE=$(cd "$(dirname "$0")" && pwd); mkdir -p "$EAR"/{tts,asr,gen,noise,txt,feat2,feat3,dl/voices,dl/sc,dl/esc}; cd "$EAR"
S=https://github.com/k2-fsa/sherpa-onnx/releases/download
# The speech network (Apache 2.0), and the made-up voices.
curl -sSL $S/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2 | tar xj -C asr
for m in vits-piper-en_US-libritts_r-medium vits-piper-en_US-arctic-medium vits-piper-en_US-l2arctic-medium vits-piper-en_GB-semaine-medium kokoro-en-v0_19 kitten-nano-en-v0_2-fp16 vits-piper-en_GB-vctk-medium vits-piper-en_US-lessac-medium vits-piper-en_US-amy-medium vits-piper-en_US-ryan-medium vits-piper-en_US-joe-medium vits-piper-en_US-john-medium vits-piper-en_US-norman-medium vits-piper-en_US-kristin-medium vits-piper-en_US-hfc_male-medium vits-piper-en_US-hfc_female-medium vits-piper-en_US-bryce-medium vits-piper-en_US-kusal-medium vits-piper-en_GB-alan-medium vits-piper-en_GB-alba-medium vits-piper-en_GB-cori-medium vits-piper-en_GB-jenny_dioco-medium vits-piper-en_GB-northern_english_male-medium; do curl -sSL $S/tts-models/$m.tar.bz2 | tar xj -C tts; done
# Real people and real rooms with a TV, music or a crowd (VOiCES), single words (MSWC, Speech Commands), noises (ESC-50, MS-SNSD).
curl -sS --retry 3 https://lab41openaudiocorpus.s3.amazonaws.com/VOiCES_devkit.tar.gz | tar xz -C dl/voices --exclude='*tone*' --exclude='*swoop*' --exclude='*distractors*mc02*' --exclude='*distractors*mc03*' --exclude='*distractors*mc04*' --exclude='*distractors*mc07*' --exclude='*distractors*mc08*' --exclude='*distractors*mc09*' --exclude='*distractors*mc1[013456789]*' --exclude='*distractors*mc20*'
curl -sS https://storage.googleapis.com/public-datasets-mswc/audio/en.tar.gz | python3 "$HERE/mswc.py"
curl -sSL https://storage.googleapis.com/download.tensorflow.org/data/speech_commands_v0.02.tar.gz | tar xz -C dl/sc
curl -sSL https://codeload.github.com/karolpiczak/ESC-50/tar.gz/refs/heads/master | tar xz -C dl/esc
git clone -q --depth 1 https://github.com/microsoft/MS-SNSD dl/snsd
# Ordinary sentences: the webtext and movie_reviews folders of NLTK's data, in txt/.
