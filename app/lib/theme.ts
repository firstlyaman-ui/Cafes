import { Platform } from "react-native";

/**
 * Warm, quiet neutrals with one accent, in the style of current QR-menu and
 * POS apps (Toast, Square, shadcn-based open source menus): lots of white
 * space, soft borders, and text that passes WCAG AA on every surface.
 */
export const colors = {
  bg: "#FAF8F5",
  ink: "#1C1917",
  muted: "#57534E",
  faint: "#736C64", // 4.5:1 or better on bg, wash and paper (WCAG AA)
  line: "#E7E3DD",
  wash: "#F2EFEA",
  gold: "#E8B62C",
  goldText: "#805800",
  controlLine: "#857D70",
  goldSoft: "#FBEFC8",
  dark: "#1C1917",
  grayBtn: "#44403C",
  danger: "#B42318",
  dangerSoft: "#FDECEA",
  ready: "#15803D",
  readySoft: "#E8F5EC",
  info: "#2563EB",
  white: "#FFFFFF",
  paper: "#FBF8F1",
  overlay: "rgba(28,25,23,0.45)",
  success: "#15803D",
  veg: "#15803D",
  nonVeg: "#9A3412",
};

/** Font families. On the web the page loads DM Sans and Fraunces; phones use their system faces. */
export const fonts = {
  sans: Platform.select({ web: '"DM Sans", ui-sans-serif, system-ui, sans-serif', default: undefined }),
  serif: Platform.select({ web: 'Fraunces, Georgia, "Times New Roman", serif', ios: "Georgia", android: "serif", default: undefined }),
};

export const space = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 24,
  xl: 40,
};

export const type = {
  kicker: {
    fontSize: 11,
    letterSpacing: 2.2,
    fontWeight: "700" as const,
    textTransform: "uppercase" as const,
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "800" as const,
    letterSpacing: 0.4,
  },
  section: {
    fontSize: 18,
    fontWeight: "800" as const,
    letterSpacing: 0.6,
    textTransform: "uppercase" as const,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: "400" as const,
  },
  small: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "400" as const,
  },
};

/** Soft elevation: a hint of depth, never a hard drop shadow. */
export const shadow = {
  card: {
    shadowColor: "#1C1917",
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  hard: {
    shadowColor: "#1C1917",
    shadowOpacity: 0.1,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
};

/** Corner radius for cards, buttons and inputs. */
export const radius = 14;
export const borderWidth = 1;

/** Choose a readable foreground for the owner's configurable accent. */
export function accentForeground(color: string): string {
  const hex = /^#[0-9a-f]{6}$/i.test(color) ? color.slice(1) : colors.gold.slice(1);
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i+2), 16) / 255)
    .map((c) => c <= .04045 ? c / 12.92 : ((c+.055)/1.055)**2.4);
  const lum = .2126*rgb[0] + .7152*rgb[1] + .0722*rgb[2];
  return (lum+.05)/.05 >= 1.05/(lum+.05) ? "#000000" : "#FFFFFF";
}
