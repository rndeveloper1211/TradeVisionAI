const dark = {
  background: "#0b111a",
  surface: "#111a26",
  card: "#141f2c",
  border: "#273648",
  primary: "#59e2bf",
  secondary: "#25374b",
  text: "#e9f1f8",
  muted: "#96a9bd",
  bullish: "#68e4ad",
  bearish: "#ff8594",
  warning: "#f4c77c",
  success: "#68e4ad",
  error: "#ff8594",
};
type Token = keyof typeof dark;
export const themes: Record<"dark" | "light", Record<Token, string>> = {
  dark,
  light: {
    background: "#edf2f7",
    surface: "#fff",
    card: "#f7fafc",
    border: "#cbd7e2",
    primary: "#007963",
    secondary: "#e0eaf1",
    text: "#152637",
    muted: "#50667d",
    bullish: "#13764e",
    bearish: "#aa2640",
    warning: "#885605",
    success: "#13764e",
    error: "#aa2640",
  },
};
