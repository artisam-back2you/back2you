import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, EASE_ENTER, FONT_FAMILY } from "../theme";

/** Outro CTA card: "Lost something?" + tagline + URL pill, rising in. */
export const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = interpolate(frame, [0, 0.6 * fps], [0, 1], {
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
        gap: 20,
        opacity: enter,
        transform: `translateY(${(1 - enter) * 30}px)`,
        fontFamily: FONT_FAMILY,
      }}
    >
      <div style={{ color: COLORS.onPrimary, fontSize: 56, fontWeight: 800 }}>
        Lost &amp; found, minus the lost.
      </div>
      <div style={{ color: "rgba(255,255,255,0.9)", fontSize: 32 }}>
        Log it. Search it. Return it.
      </div>
      <div
        style={{
          marginTop: 12,
          background: COLORS.onPrimary,
          color: COLORS.primary,
          padding: "16px 36px",
          borderRadius: 999,
          fontSize: 28,
          fontWeight: 700,
        }}
      >
        back2you.artisam.xyz
      </div>
    </div>
  );
};