import React from "react";
import { FONT_FAMILY } from "../theme";

/** Height of the chrome's top bar — scenes use it to size the content area. */
export const CHROME_BAR_HEIGHT = 56;

/** A browser window frame (traffic lights + URL pill) wrapping scene content. */
export const BrowserChrome: React.FC<{
  url: string;
  children: React.ReactNode;
}> = ({ url, children }) => {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#ffffff",
        borderRadius: 16,
        overflow: "hidden",
        border: "1px solid #c4c7cf",
        boxShadow: "0 30px 80px rgba(0,0,0,0.25)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        style={{
          height: CHROME_BAR_HEIGHT,
          flexShrink: 0,
          background: "#f0f3f7",
          borderBottom: "1px solid #d8dce3",
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 18px",
        }}
      >
        <span style={{ width: 12, height: 12, borderRadius: 999, background: "#ff5f57" }} />
        <span style={{ width: 12, height: 12, borderRadius: 999, background: "#febc2e" }} />
        <span style={{ width: 12, height: 12, borderRadius: 999, background: "#28c840" }} />
        <div
          style={{
            flex: 1,
            background: "#ffffff",
            border: "1px solid #d8dce3",
            borderRadius: 999,
            padding: "6px 16px",
            color: "#44474e",
            fontSize: 18,
            fontFamily: FONT_FAMILY,
          }}
        >
          {url}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, background: "#fff" }}>{children}</div>
    </div>
  );
};