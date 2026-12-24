/**
 * Chart palette aligned with Microsoft Fluent 2 shared colors
 * (packages/tokens/src/global/colors.ts) and the Teams brand ramp.
 *
 * Reference:
 * https://fluent2.microsoft.design/color
 * https://github.com/microsoft/fluentui/blob/master/packages/tokens/src/global/colors.ts
 */

/**
 * Categorical colors for light mode — used when assigning colors to data series
 * by index.
 */
enum ChartCategoricalLightColors {
  Blue = "#0078D4",
  Yellow = "#EAA300",
  Pink = "#E43BA6",
  Purple = "#5C2E91",
  Teal = "#038387",
  Orange = "#CA5010",
}

/**
 * Categorical colors for dark mode
 */
enum ChartCategoricalDarkColors {
  Blue = "#479EF5",
  Yellow = "#F2C661",
  Pink = "#EF85C8",
  Purple = "#9470BD",
  Teal = "#4CB4B7",
  Orange = "#DF8E64",
}

/**
 * Semantic colors for light mode — used to convey meaning (status, severity)
 * rather than just distinguishing series. Use via `ChartPalette.semantic()`.
 */
enum ChartSemanticLightColors {
  Attention = "#C50F1F",
  Warning = "#F7630C",
  Success = "#107C10",
  Neutral = "#D0E7F8",
  Disabled = "#BDBDBD",
  Skeleton = "#E0E0E0",
}

/**
 * Semantic colors for dark mode
 */
enum ChartSemanticDarkColors {
  Attention = "#DC5E62",
  Warning = "#FAA06B",
  Success = "#54B054",
  Neutral = "#A9D3F2",
  Disabled = "#666666",
  Skeleton = "#3D3D3D",
}

export type ChartSemanticColorName =
  | "Attention"
  | "Warning"
  | "Success"
  | "Neutral"
  | "Disabled"
  | "Skeleton";

/**
 * Sequential color palettes for light mode with the base color in position #2
 * of the array. Derived from the Fluent blue ramp.
 */
const sequentialLight = {
  blues: ["#D0E7F8", "#A9D3F2", "#5CAAE5", "#0078D4", "#004377"],
};

/**
 * Sequential color palettes for dark mode. Derived from the Fluent blue ramp.
 */
const sequentialDark = {
  blues: ["#002440", "#005BA1", "#0078D4", "#5CAAE5", "#D0E7F8"],
};

/** Colours for GeoJSON-based map charts. */
export interface MapColors {
  /** Fill for land / no-data regions. */
  area: string;
  /** Default bubble fill (the chart palette blue). */
  bubble: string;
  /**
   * Sequential ramp (low → high) for shading choropleth regions. Tuned so the
   * lowest band stays clearly distinct from the neutral no-data fill in both
   * modes.
   */
  scale: string[];
}

/** Neutral land fill per mode (Fluent grey88 / grey24). */
const mapAreaByMode = {
  light: "#E6E6E6",
  dark: "#3D3D3D",
} as const;

/**
 * Choropleth shading ramp per mode (ordered low → high), anchored on the shared
 * Fluent blue primary `#0078D4` (same as BubbleMap and `categorical(0)`).
 */
const mapScaleByMode = {
  light: ["#A9D3F2", "#5CAAE5", "#0078D4", "#005BA1", "#004377"],
  dark: ["#004377", "#005BA1", "#0078D4", "#5CAAE5", "#A9D3F2"],
} as const;

/**
 * Ordered list of categorical colors for light mode, indexed by series position.
 * Used as the default ECharts color palette when `isDarkMode` is `false`.
 */
export const CHART_LIGHT_COLORS = [
  ChartCategoricalLightColors.Blue,
  ChartCategoricalLightColors.Yellow,
  ChartCategoricalLightColors.Pink,
  ChartCategoricalLightColors.Purple,
  ChartCategoricalLightColors.Teal,
  ChartCategoricalLightColors.Orange,
];

/**
 * Ordered list of categorical colors for dark mode, indexed by series position.
 * Used as the default ECharts color palette when `isDarkMode` is `true`.
 */
export const CHART_DARK_COLORS = [
  ChartCategoricalDarkColors.Blue,
  ChartCategoricalDarkColors.Yellow,
  ChartCategoricalDarkColors.Pink,
  ChartCategoricalDarkColors.Purple,
  ChartCategoricalDarkColors.Teal,
  ChartCategoricalDarkColors.Orange,
];

/**
 * Utilities for resolving chart colors by semantic name or series index.
 * All functions accept an `isDarkMode` flag and return the appropriate color string.
 */
export namespace ChartPalette {
  /**
   * Returns the hex color for a named semantic value (status, severity, etc.).
   *
   * @example
   * ```ts
   * ChartPalette.semantic("Attention")           // "#C50F1F" (light)
   * ChartPalette.semantic("Warning", true)       // "#FAA06B" (dark)
   * ```
   */
  export function semantic(
    name: ChartSemanticColorName,
    isDarkMode = false,
  ): string {
    return isDarkMode
      ? ChartSemanticDarkColors[name]
      : ChartSemanticLightColors[name];
  }

  /**
   * Returns the categorical color for a given series index.
   * Wraps around via modulo when `index` exceeds the palette length (6 colors).
   *
   * @example
   * ```ts
   * ChartPalette.categorical(0)        // Blue (light)
   * ChartPalette.categorical(0, true)  // Blue (dark)
   * ChartPalette.categorical(6)        // wraps back to Blue
   * ```
   */
  export function categorical(index: number, isDarkMode = false): string {
    return isDarkMode
      ? CHART_DARK_COLORS[index % CHART_DARK_COLORS.length]
      : CHART_LIGHT_COLORS[index % CHART_LIGHT_COLORS.length];
  }

  /**
   * Returns all steps of a named sequential palette as an array.
   *
   * @example
   * ```ts
   * ChartPalette.sequential("blues")        // 5-step array (light)
   * ChartPalette.sequential("blues", true)  // 5-step array (dark)
   * ```
   */
  export function sequential(
    palette: keyof typeof sequentialLight,
    isDarkMode = false,
  ): string[] {
    return isDarkMode
      ? [...sequentialDark[palette]]
      : [...sequentialLight[palette]];
  }

  /**
   * Returns the hex color for chart text/labels.
   *
   * @example
   * ```ts
   * ChartPalette.text("primary")        // "#616161" (light)
   * ChartPalette.text("primary", true)  // "#D6D6D6" (dark)
   * ChartPalette.text("secondary")      // "#707070" (light)
   * ```
   */
  export function text(variant: "primary" | "secondary", isDarkMode = false) {
    const colors = {
      light: { primary: "#616161", secondary: "#707070" },
      dark: { primary: "#D6D6D6", secondary: "#ADADAD" },
    };
    return isDarkMode ? colors.dark[variant] : colors.light[variant];
  }

  /** Returns colors for GeoJSON-based map charts. */
  export function mapColors(isDarkMode = false): MapColors {
    const mode = isDarkMode ? "dark" : "light";

    return {
      area: mapAreaByMode[mode],
      bubble: categorical(0, isDarkMode),
      scale: [...mapScaleByMode[mode]],
    };
  }
}
