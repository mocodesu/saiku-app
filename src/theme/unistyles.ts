import { StyleSheet } from "react-native-unistyles";

const theme = {
  colors: {
    background: "#090A0F",
    surface: "#11141D",
    text: "#F5F1E8",
    muted: "#9A9DA8",
    accent: "#C6A15B",
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
  },
} as const;

StyleSheet.configure({
  themes: {
    vault: theme,
  },
  settings: {
    initialTheme: "vault",
  },
});

declare module "react-native-unistyles" {
  export interface UnistylesThemes {
    vault: typeof theme;
  }
}
