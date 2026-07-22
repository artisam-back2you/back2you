import React from "react";
import { Sequence, staticFile, useVideoConfig } from "remotion";
import { Video } from "@remotion/media";
import { BrowserChrome, CHROME_BAR_HEIGHT } from "../components/BrowserChrome";
import { Caption } from "../components/Caption";
import { KenBurns } from "../components/KenBurns";
import { CAPTURE_HEIGHT, CAPTURE_WIDTH, HEIGHT } from "../theme";

const PAD = 60; // canvas padding around the browser frame
const FRAME_H = HEIGHT - PAD * 2;
// Scale the 1280x800 capture to exactly fill the chrome's content area, and
// size the chrome to wrap it — no letterboxing, no cropping.
const SCALE = (FRAME_H - CHROME_BAR_HEIGHT) / CAPTURE_HEIGHT;
const CHROME_W = CAPTURE_WIDTH * SCALE;

// user-text.webm is ~5.1s: ~1.1s page settle, then typing + Search + results.
const CLIP_TRIM_S = 1.1;
const CLIP_END_S = 4; // clip plays 0–4s of the scene; results still 4–9s

export const UserText: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#eef2f7",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
      }}
    >
      <div style={{ width: CHROME_W, height: FRAME_H, position: "relative" }}>
        <BrowserChrome url="localhost:3000/?t=demo">
          <div
            style={{
              width: CAPTURE_WIDTH,
              height: CAPTURE_HEIGHT,
              transform: `scale(${SCALE})`,
              transformOrigin: "top left",
              position: "relative",
            }}
          >
            <Sequence from={0} durationInFrames={CLIP_END_S * fps} premountFor={fps}>
              <Video
                src={staticFile("captures/user-text.webm")}
                trimBefore={Math.round(CLIP_TRIM_S * fps)}
                muted
                style={{ width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT }}
              />
            </Sequence>
            <Sequence from={CLIP_END_S * fps} premountFor={fps}>
              <KenBurns src="captures/user-text-results.png" />
            </Sequence>
          </div>
        </BrowserChrome>
      </div>
      <Sequence from={0} durationInFrames={CLIP_END_S * fps}>
        <Caption text="Describe what you lost — in your own words" />
      </Sequence>
      <Sequence from={CLIP_END_S * fps}>
        <Caption text="Matches are masked — confirm in person" />
      </Sequence>
    </div>
  );
};
