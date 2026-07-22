import React from "react";
import { AbsoluteFill, Img, Sequence, staticFile, useVideoConfig } from "remotion";
import { BrowserChrome, CHROME_BAR_HEIGHT } from "../components/BrowserChrome";
import { Caption } from "../components/Caption";
import { KenBurns } from "../components/KenBurns";
import { AnimatedCursor } from "../components/AnimatedCursor";
import { CAPTURE_HEIGHT, CAPTURE_WIDTH, HEIGHT } from "../theme";

const PAD = 60;
const FRAME_H = HEIGHT - PAD * 2;
const SCALE = (FRAME_H - CHROME_BAR_HEIGHT) / CAPTURE_HEIGHT;
const CHROME_W = CAPTURE_WIDTH * SCALE;

const SWITCH_S = 3; // drop-zone still 0–3s, mocked results 3–6s

export const UserPhoto: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill
      style={{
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
            <Sequence from={0} durationInFrames={SWITCH_S * fps} premountFor={fps}>
              <Img
                src={staticFile("captures/user-photo.png")}
                style={{ width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT, objectFit: "cover" }}
              />
              <AnimatedCursor
                x={CAPTURE_WIDTH * 0.75}
                y={CAPTURE_HEIGHT * 0.35}
                clickAt={1.5 * fps}
              />
            </Sequence>
            <Sequence from={SWITCH_S * fps} premountFor={fps}>
              <KenBurns src="captures/user-photo-results.png" />
            </Sequence>
          </div>
        </BrowserChrome>
      </div>
      <Sequence from={0} durationInFrames={SWITCH_S * fps}>
        <Caption text="Or search by photo" />
      </Sequence>
      <Sequence from={SWITCH_S * fps}>
        <Caption text="Illustrative — demo data" />
      </Sequence>
    </AbsoluteFill>
  );
};
