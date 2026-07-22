import React from "react";
import { Composition } from "remotion";
import { SearchDemo } from "./SearchDemo";
import { FPS, HEIGHT, TOTAL_DURATION, WIDTH } from "./theme";

export const RemotionRoot: React.FC = () => (
  <Composition
    id="SearchDemo"
    component={SearchDemo}
    durationInFrames={TOTAL_DURATION}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
  />
);
