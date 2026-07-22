import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { EASE_ENTER } from "../theme";

/** Synthetic cursor at (x, y) with a click-ring pulse at frame `clickAt`. */
export const AnimatedCursor: React.FC<{
  x: number;
  y: number;
  clickAt?: number;
}> = ({ x, y, clickAt }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 6], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_ENTER,
  });
  const ring =
    clickAt !== undefined
      ? interpolate(frame, [clickAt, clickAt + 12], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 0;
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        opacity,
        transform: "translate(-4px, -4px)",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          width: 28,
          height: 28,
          border: "2px solid #003d9b",
          borderRadius: 999,
          position: "absolute",
          left: -14,
          top: -14,
          transform: `scale(${0.6 + ring * 1.2})`,
          opacity: 1 - ring,
        }}
      />
      <div
        style={{
          width: 0,
          height: 0,
          borderTop: "16px solid transparent",
          borderBottom: "16px solid transparent",
          borderLeft: "22px solid #003d9b",
          borderRadius: 3,
        }}
      />
    </div>
  );
};