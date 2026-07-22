import React from "react";
import { Composition } from "remotion";
import { SearchDemo } from "./SearchDemo";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="SearchDemo"
      component={SearchDemo}
      durationInFrames={90}
      fps={30}
      width={1920}
      height={1080}
    />
  );
};