import React from "react";
import { Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { EASE_IN_OUT } from "../theme";

/** Slow zoom/pan (Ken Burns) over a still image from public/captures. */
export const KenBurns: React.FC<{
  src: string;
  from?: number;
  durationInFrames?: number;
}> = ({ src, from = 0, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { durationInFrames: total } = useVideoConfig();
  const dur = durationInFrames ?? total;
  const local = frame - from;
  const scale = interpolate(local, [0, dur], [1.0, 1.12], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_OUT,
  });
  const x = interpolate(local, [0, dur], [0, -40], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_OUT,
  });
  const y = interpolate(local, [0, dur], [0, -24], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_OUT,
  });
  return (
    <div style={{ width: "100%", height: "100%", overflow: "hidden" }}>
      <Img
        src={staticFile(src)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `scale(${scale}) translate(${x}px, ${y}px)`,
        }}
      />
    </div>
  );
};