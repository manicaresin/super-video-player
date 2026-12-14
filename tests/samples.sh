#!/bin/sh
# Create short synthetic inputs with distinct audio frequencies for integration tests.
set -eu
mkdir -p test-media
ffmpeg -loglevel error -y -f lavfi -i testsrc2=s=480x270:r=24:d=10 -f lavfi -i sine=frequency=450:sample_rate=48000:duration=10 -f lavfi -i sine=frequency=720:sample_rate=48000:duration=10 -map 0 -map 1 -map 2 -c:v libx264 -g 24 -threads 3 -ac 2 -c:a:0 ac3 -c:a:1 aac -metadata:s:a:0 language=eng -metadata:s:a:1 language=fra test-media/multi.mkv
for codec in eac3 dca truehd; do
 ffmpeg -y -loglevel error -i test-media/multi.mkv -map 0:v -map 0:a:1 -c:v copy -c:a "$codec" -strict -2 "test-media/$codec.mkv"
done
ffmpeg -y -loglevel error -i test-media/multi.mkv -map 0:v -map 0:a:1 -c:v libx265 -preset ultrafast -x265-params pools=2:log-level=error -g 24 -tag:v hvc1 -c:a copy test-media/hevc.mp4
ffmpeg -y -loglevel error -i test-media/multi.mkv -map 0:v -map 0:a:1 -c copy -f mpegts test-media/clip.ts
ffmpeg -y -loglevel error -i test-media/multi.mkv -map 0:v -map 0:a:1 -c:v libvpx-vp9 -speed 8 -deadline realtime -threads 3 -c:a libopus test-media/clip.webm
ffmpeg -y -loglevel error -i test-media/multi.mkv -map 0:a:1 -c:a flac test-media/sound.flac
