import React from "react";
import { AbsoluteFill, Sequence, staticFile, useVideoConfig } from "remotion";
import { Video } from "@remotion/media";
import { BrowserChrome, CHROME_BAR_HEIGHT } from "../components/BrowserChrome";
import { Caption } from "../components/Caption";
import { KenBurns } from "../components/KenBurns";
import { CAPTURE_HEIGHT, CAPTURE_WIDTH, HEIGHT } from "../theme";

const PAD = 60;
const FRAME_H = HEIGHT - PAD * 2;
const SCALE = (FRAME_H - CHROME_BAR_HEIGHT) / CAPTURE_HEIGHT;
const CHROME_W = CAPTURE_WIDTH * SCALE;

// admin.webm is ~4.4s: ~0.4s settle, then the "north face" filter typing.
const LOGIN_END_S = 2.5; // login still 0–2.5s
const CLIP_TRIM_S = 0.4;
const CLIP_END_S = 6.5; // clip 2.5–6.5s (4s), filtered-table still 6.5–12s

export const Admin: React.FC = () => {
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
        <BrowserChrome url="back2you.artisam.xyz/inventory">
          <div
            style={{
              width: CAPTURE_WIDTH,
              height: CAPTURE_HEIGHT,
              transform: `scale(${SCALE})`,
              transformOrigin: "top left",
              position: "relative",
            }}
          >
            <Sequence from={0} durationInFrames={LOGIN_END_S * fps} premountFor={fps}>
              <KenBurns src="captures/admin-login.png" />
            </Sequence>
            <Sequence
              from={LOGIN_END_S * fps}
              durationInFrames={(CLIP_END_S - LOGIN_END_S) * fps}
              premountFor={fps}
            >
              <Video
                src={staticFile("captures/admin.webm")}
                trimBefore={Math.round(CLIP_TRIM_S * fps)}
                muted
                style={{ width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT }}
              />
            </Sequence>
            <Sequence from={CLIP_END_S * fps} premountFor={fps}>
              <KenBurns src="captures/admin-results.png" />
            </Sequence>
          </div>
        </BrowserChrome>
      </div>
      <Sequence from={0} durationInFrames={LOGIN_END_S * fps}>
        <Caption text="Staff sign in" />
      </Sequence>
      <Sequence from={LOGIN_END_S * fps} durationInFrames={(CLIP_END_S - LOGIN_END_S) * fps}>
        <Caption text="Search the inventory by name" />
      </Sequence>
      <Sequence from={CLIP_END_S * fps}>
        <Caption text="Filtered, exported, claimed — all in one place" />
      </Sequence>
    </AbsoluteFill>
  );
};
