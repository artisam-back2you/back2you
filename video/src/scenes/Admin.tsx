import React from "react";
import { COLORS, FONT_FAMILY } from "../theme";

export const Admin: React.FC = () => (
  <div
    style={{
      width: "100%",
      height: "100%",
      background: COLORS.background,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      color: COLORS.onSurface,
      fontSize: 48,
      fontFamily: FONT_FAMILY,
    }}
  >
    Admin inventory search (placeholder)
  </div>
);
