import test from "node:test";
import assert from "node:assert/strict";
import { time, asVtt, clamp, isCaption, sampleCues } from "../lib/media.ts";
test("timestamps handle long and unloaded videos", () => {
  assert.deepEqual([NaN, Infinity, -3, 67.8, 3690].map(time), [
    "00:00",
    "00:00",
    "00:00",
    "01:07",
    "1:01:30",
  ]);
});
test("SRT timestamps convert without altering dialogue", () => {
  const text = "\uFEFF1\r\n00:01:00,000 --> 00:01:03,500\r\nOne, two.";
  assert.equal(
    asVtt(text),
    "WEBVTT\n\n1\n00:01:00.000 --> 00:01:03.500\nOne, two.\n",
  );
  assert.equal(asVtt(sampleCues), sampleCues);
  assert.throws(() => asVtt("no cues"));
  assert.ok(isCaption("movie.SRT"));
});
test("volume and seek stay within bounds", () => {
  assert.equal(clamp(1.2), 1);
  assert.equal(clamp(-10, 30), 0);
  assert.equal(clamp(200, 60), 60);
});
import { plainCues, activeCue } from "../lib/media.ts";
test("canvas captions are plain text and end at the cue boundary", () => {
  const cues = plainCues(
    "WEBVTT\n\n00:00.500 --> 00:02.000\n<b>Hello</b>\nworld\n\n00:03.000 --> 00:04.000\nNext",
  );
  assert.equal(activeCue(cues, 0), "");
  assert.equal(activeCue(cues, 1), "Hello\nworld");
  assert.equal(activeCue(cues, 2), "");
  assert.equal(activeCue(cues, 3), "Next");
});
