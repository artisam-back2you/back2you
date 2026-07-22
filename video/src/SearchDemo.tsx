import React from "react";
import { Series } from "remotion";
import { SCENE_DURATIONS } from "./theme";
import { Intro } from "./scenes/Intro";
import { UserText } from "./scenes/UserText";
import { UserPhoto } from "./scenes/UserPhoto";
import { Admin } from "./scenes/Admin";
import { Outro } from "./scenes/Outro";

export const SearchDemo: React.FC = () => (
  <Series>
    <Series.Sequence durationInFrames={SCENE_DURATIONS.intro}>
      <Intro />
    </Series.Sequence>
    <Series.Sequence durationInFrames={SCENE_DURATIONS.userText}>
      <UserText />
    </Series.Sequence>
    <Series.Sequence durationInFrames={SCENE_DURATIONS.userPhoto}>
      <UserPhoto />
    </Series.Sequence>
    <Series.Sequence durationInFrames={SCENE_DURATIONS.admin}>
      <Admin />
    </Series.Sequence>
    <Series.Sequence durationInFrames={SCENE_DURATIONS.outro}>
      <Outro />
    </Series.Sequence>
  </Series>
);
