import { describe, expect, it } from "vitest";
import {
  FPS,
  HEIGHT,
  SCENE_DURATIONS,
  TOTAL_DURATION,
  WIDTH,
} from "./theme";

describe("theme timing", () => {
  it("fps is 30 and canvas is 1920x1080", () => {
    expect(FPS).toBe(30);
    expect(WIDTH).toBe(1920);
    expect(HEIGHT).toBe(1080);
  });

  it("scene durations match the 3/9/6/12/4 second plan, in frames", () => {
    expect(SCENE_DURATIONS.intro).toBe(3 * FPS);
    expect(SCENE_DURATIONS.userText).toBe(9 * FPS);
    expect(SCENE_DURATIONS.userPhoto).toBe(6 * FPS);
    expect(SCENE_DURATIONS.admin).toBe(12 * FPS);
    expect(SCENE_DURATIONS.outro).toBe(4 * FPS);
  });

  it("total duration is the sum of scenes (34s = 1020 frames)", () => {
    const sum =
      SCENE_DURATIONS.intro +
      SCENE_DURATIONS.userText +
      SCENE_DURATIONS.userPhoto +
      SCENE_DURATIONS.admin +
      SCENE_DURATIONS.outro;
    expect(TOTAL_DURATION).toBe(sum);
    expect(TOTAL_DURATION).toBe(34 * FPS);
  });
});