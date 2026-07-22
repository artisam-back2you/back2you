import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, EASE_ENTER, FONT_FAMILY } from "../theme";

/** Branded title card: logo mark + "Back2You" + tagline, fading in/out. */
export const Intro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = interpolate(
    frame,
    [0, 0.6 * fps, 2.5 * fps, 3 * fps],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const y = interpolate(frame, [0, 0.8 * fps], [40, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_ENTER,
  });
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: `radial-gradient(circle at 50% 40%, ${COLORS.primary}, ${COLORS.primaryDark})`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 24,
        opacity,
        transform: `translateY(${y}px)`,
        fontFamily: FONT_FAMILY,
      }}
    >
      <div
        style={{
          width: 104,
          height: 104,
          borderRadius: 28,
          background: "#ffffff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 60,
        }}
      >
        📦
      </div>
      <div
        style={{ color: COLORS.onPrimary, fontSize: 80, fontWeight: 800, letterSpacing: -1 }}
      >
        Back2You
      </div>
      <div style={{ color: "rgba(255,255,255,0.85)", fontSize: 30 }}>
        Lost &amp; found, minus the lost.
      </div>
    </div>
  );
};