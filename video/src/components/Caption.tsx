import React from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { EASE_ENTER, FONT_FAMILY } from "../theme";

/** Bottom-centered caption pill that fades + rises in over ~0.4s. */
export const Caption: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = interpolate(frame, [0, 0.4 * fps], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_ENTER,
  });
  const y = interpolate(frame, [0, 0.4 * fps], [16, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_ENTER,
  });
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 64,
        display: "flex",
        justifyContent: "center",
        opacity,
        transform: `translateY(${y}px)`,
      }}
    >
      <div
        style={{
          background: "rgba(26,28,30,0.85)",
          color: "#ffffff",
          padding: "14px 28px",
          borderRadius: 999,
          fontSize: 30,
          fontWeight: 600,
          fontFamily: FONT_FAMILY,
        }}
      >
        {text}
      </div>
    </div>
  );
};