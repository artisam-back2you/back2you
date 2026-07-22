import React from "react";
import { COLORS, FONT_FAMILY } from "./theme";

export const SearchDemo: React.FC = () => {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: COLORS.primary,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: COLORS.onPrimary,
        fontSize: 80,
        fontFamily: FONT_FAMILY,
      }}
    >
      Back2You demo (scaffold)
    </div>
  );
};