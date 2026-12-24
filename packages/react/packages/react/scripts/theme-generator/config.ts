/**
 * Account Theme Configuration
 *
 * Single source of truth for all semantic color tokens and typography.
 * This config is used to generate:
 * - theme-aether.css (base theme)
 * - theme-fedramp.css (fedramp overrides)
 * - Any future theme files
 *
 * Visual language: Microsoft Fluent 2 + Microsoft Teams.
 * References:
 * - https://fluent2.microsoft.design/design-tokens
 * - https://fluent2.microsoft.design/color-tokens2
 * - https://fluent2.microsoft.design/typography
 * - https://github.com/microsoft/fluentui/tree/master/packages/tokens/src
 *   (global/colors.ts, global/brandColors.ts, global/fonts.ts,
 *    alias/lightColor.ts, alias/teamsDarkColor.ts)
 *
 * Token naming:
 * - Key = current token name used in codebase
 * - newName = future name (empty string = no migration planned)
 */

import type { ThemeConfig } from "./types.js";

export const THEME_CONFIG: ThemeConfig = {
  /**
   * Text color tokens
   * Used with: text-{token}
   * CSS variable: --text-color-{token}
   */
  text: {
    "aether-default": {
      newName: "",
      description: "Fluent colorNeutralForeground1",
      theme: {
        aether: {
          light: "var(--color-aether-grey-14, #242424)",
          dark: "var(--color-aether-white, #ffffff)",
        },
      },
    },
    "aether-inverse": {
      newName: "",
      theme: {
        aether: {
          light: "var(--color-aether-white, #ffffff)",
          dark: "var(--color-aether-grey-14, #242424)",
        },
      },
    },
    "aether-strong": {
      newName: "",
      theme: {
        aether: {
          light: "var(--color-aether-grey-10, #1a1a1a)",
          dark: "var(--color-aether-white, #ffffff)",
        },
      },
    },
    "aether-subtle": {
      newName: "",
      description: "Fluent colorNeutralForeground3",
      theme: {
        aether: {
          light: "var(--color-aether-grey-38, #616161)",
          dark: "var(--color-aether-grey-68, #adadad)",
        },
      },
    },
    "aether-inactive": {
      newName: "",
      description: "Fluent colorNeutralForegroundDisabled",
      theme: {
        aether: {
          light: "var(--color-aether-grey-74, #bdbdbd)",
          dark: "var(--color-aether-grey-36, #5c5c5c)",
        },
      },
    },
    "aether-placeholder": {
      newName: "",
      description: "Fluent colorNeutralForeground4",
      theme: {
        aether: {
          light: "var(--color-aether-grey-44, #707070)",
          dark: "var(--color-aether-grey-60, #999999)",
        },
      },
    },
    "aether-brand": {
      newName: "",
      description: "Teams brand foreground (Fluent colorBrandForeground1)",
      theme: {
        aether: {
          light: "var(--color-aether-brand-80, #5b5fc7)",
          dark: "var(--color-aether-brand-100, #7f85f5)",
        },
      },
    },
    "aether-link": {
      newName: "",
      description: "Fluent colorBrandForegroundLink (Teams brand)",
      theme: {
        aether: {
          light: "var(--color-aether-brand-70, #4f52b2)",
          dark: "var(--color-aether-brand-100, #7f85f5)",
        },
      },
    },
    "aether-info": {
      newName: "",
      description: "Fluent blue informational foreground",
      theme: {
        aether: {
          light: "#005a9e",
          dark: "#479ef5",
        },
      },
    },
    "aether-success": {
      newName: "",
      description: "Fluent colorStatusSuccessForeground1",
      theme: {
        aether: {
          light: "var(--color-aether-emerald-700, #0e700e)",
          dark: "var(--color-aether-emerald-400, #54b054)",
        },
      },
    },
    "aether-danger": {
      newName: "",
      description: "Fluent colorStatusDangerForeground1",
      theme: {
        aether: {
          light: "var(--color-aether-red-700, #bc2f32)",
          dark: "var(--color-aether-red-400, #e37d80)",
        },
      },
    },
    "aether-warning": {
      newName: "",
      description: "Fluent warning foreground",
      theme: {
        aether: {
          light: "#bc4b09",
          dark: "var(--color-aether-orange-300, #faa06b)",
        },
      },
    },

    /*
     * Badge text color tokens
     * Subtle variants need colored text; inverted needs flipping text
     */
    "aether-badge-orange-subtle": {
      newName: "",
      description: "Text color for subtle orange badge",
      theme: {
        aether: {
          light: "var(--color-aether-orange-800, #8a3707)",
          dark: "var(--color-aether-orange-200, #fdcfb4)",
        },
      },
    },
    "aether-badge-teal-subtle": {
      newName: "",
      description: "Text color for subtle teal badge",
      theme: {
        aether: {
          light: "var(--color-aether-teal-800, #02494c)",
          dark: "var(--color-aether-teal-200, #9bd9db)",
        },
      },
    },
    "aether-badge-neutral-subtle": {
      newName: "",
      description: "Text color for subtle neutral badge",
      theme: {
        aether: {
          light: "var(--color-aether-grey-26, #424242)",
          dark: "var(--color-aether-grey-84, #d6d6d6)",
        },
      },
    },
    "aether-badge-inverted": {
      newName: "",
      description:
        "Text color for inverted badge (white in light, black in dark)",
      theme: {
        aether: {
          light: "var(--color-aether-white, #ffffff)",
          dark: "var(--color-aether-black, #000000)",
        },
      },
    },
  },

  /**
   * Color tokens
   * Used with: bg-{token}, border-{token}, ring-{token}, etc.
   * CSS variable: --color-{token}
   */
  color: {
    "aether-canvas": {
      newName: "",
      description: "Fluent colorNeutralBackground2",
      theme: {
        aether: {
          light: "var(--color-aether-grey-98, #fafafa)",
          dark: "var(--color-aether-grey-14, #242424)",
        },
        fedramp: {
          light: "#5b697c",
          dark: "#5b697c",
        },
      },
    },
    "aether-elevated": {
      newName: "",
      description: "Fluent elevated/card surface",
      theme: {
        aether: {
          light: "var(--color-aether-white, #ffffff)",
          dark: "var(--color-aether-grey-20, #333333)",
        },
      },
    },
    "aether-recessed": {
      newName: "",
      description: "Fluent colorNeutralBackground3",
      theme: {
        aether: {
          light: "var(--color-aether-grey-96, #f5f5f5)",
          dark: "var(--color-aether-grey-12, #1f1f1f)",
        },
      },
    },
    "aether-base": {
      newName: "",
      description: "Fluent colorNeutralBackground1",
      theme: {
        aether: {
          light: "var(--color-aether-white, #ffffff)",
          dark: "var(--color-aether-grey-16, #292929)",
        },
        fedramp: {
          light: "#5b697c",
          dark: "#5b697c",
        },
      },
    },
    "aether-tint": {
      newName: "",
      description: "Fluent subtle background hover",
      theme: {
        aether: {
          light: "var(--color-aether-grey-96, #f5f5f5)",
          dark: "var(--color-aether-grey-22, #383838)",
        },
      },
    },
    "aether-contrast": {
      newName: "",
      description: "Fluent colorNeutralBackgroundInverted",
      theme: {
        aether: {
          light: "var(--color-aether-grey-16, #292929)",
          dark: "var(--color-aether-white, #ffffff)",
        },
      },
    },
    "aether-overlay": {
      newName: "",
      theme: {
        aether: {
          light: "var(--color-aether-white, #ffffff)",
          dark: "var(--color-aether-grey-16, #292929)",
        },
      },
    },
    "aether-control": {
      newName: "",
      description: "Input and control surface",
      theme: {
        aether: {
          light: "var(--color-aether-white, #ffffff)",
          dark: "var(--color-aether-grey-16, #292929)",
        },
      },
    },
    "aether-interact": {
      newName: "",
      description: "Fluent pressed/selected neutral surface",
      theme: {
        aether: {
          light: "var(--color-aether-grey-88, #e0e0e0)",
          dark: "var(--color-aether-grey-24, #3d3d3d)",
        },
      },
    },
    "aether-fill": {
      newName: "",
      description: "Fluent neutral fill",
      theme: {
        aether: {
          light: "var(--color-aether-grey-90, #e6e6e6)",
          dark: "var(--color-aether-grey-20, #333333)",
        },
      },
    },
    "aether-fill-hover": {
      newName: "",
      description: "Fluent neutral fill hover",
      theme: {
        aether: {
          light: "var(--color-aether-grey-96, #f5f5f5)",
          dark: "var(--color-aether-grey-22, #383838)",
        },
      },
    },
    "aether-brand": {
      newName: "",
      description: "Fluent colorBrandBackground (Teams brand[80]/[70])",
      theme: {
        aether: {
          light: "var(--color-aether-brand-80, #5b5fc7)",
          dark: "var(--color-aether-brand-70, #4f52b2)",
        },
      },
    },
    "aether-brand-hover": {
      newName: "",
      description: "Fluent colorBrandBackgroundHover (Teams brand[70]/[80])",
      theme: {
        aether: {
          light: "var(--color-aether-brand-70, #4f52b2)",
          dark: "var(--color-aether-brand-80, #5b5fc7)",
        },
      },
    },
    "aether-brand-subtle": {
      newName: "",
      description: "Fluent colorBrandBackground2 (Teams brand[160]/[20])",
      theme: {
        aether: {
          light: "var(--color-aether-brand-160, #e8ebfa)",
          dark: "var(--color-aether-brand-20, #2f2f4a)",
        },
      },
    },
    "aether-line": {
      newName: "",
      description: "Fluent colorNeutralStroke2",
      theme: {
        aether: {
          light: "var(--color-aether-grey-88, #e0e0e0)",
          dark: "var(--color-aether-grey-32, #525252)",
        },
      },
    },
    "aether-hairline": {
      newName: "",
      description: "Fluent colorNeutralStroke3",
      theme: {
        aether: {
          light: "var(--color-aether-grey-94, #f0f0f0)",
          dark: "var(--color-aether-grey-24, #3d3d3d)",
        },
        fedramp: {
          light: "#c8d4e5",
          dark: "#c8d4e5",
        },
      },
    },
    "aether-focus": {
      newName: "",
      description: "Fluent colorStrokeFocus2",
      theme: {
        aether: {
          light: "var(--color-aether-black, #000000)",
          dark: "var(--color-aether-white, #ffffff)",
        },
      },
    },
    "aether-shadow-edge": {
      newName: "",
      description: "Fluent shadow key color",
      theme: {
        aether: {
          light: "rgba(0, 0, 0, 0.14)",
          dark: "rgba(0, 0, 0, 0.28)",
        },
      },
    },
    "aether-shadow-drop": {
      newName: "",
      description: "Fluent shadow ambient color",
      theme: {
        aether: {
          light: "rgba(0, 0, 0, 0.12)",
          dark: "rgba(0, 0, 0, 0.24)",
        },
      },
    },
    "aether-arrow-edge": {
      newName: "",
      description:
        "Arrow border edge fill for popover/tooltip arrows (visible in light mode). Matches the popup outline.",
      theme: {
        aether: {
          light: "rgba(0, 0, 0, 0.1)",
          dark: "transparent",
        },
      },
    },
    "aether-arrow-stroke": {
      newName: "",
      description:
        "Arrow border stroke fill for popover/tooltip arrows (visible in dark mode). Matches the popup outline.",
      theme: {
        aether: {
          light: "transparent",
          dark: "var(--color-aether-grey-32, #525252)",
        },
      },
    },
    "aether-info-tint": {
      newName: "",
      theme: {
        aether: {
          light: "#0078d414",
          dark: "#479ef526",
        },
      },
    },
    "aether-info": {
      newName: "",
      description: "Fluent blue primary",
      theme: {
        aether: {
          light: "#0078d4",
          dark: "#479ef5",
        },
      },
    },
    "aether-warning-tint": {
      newName: "",
      description: "Fluent warning background (light #fff4ce, dark #433519)",
      theme: {
        aether: {
          light: "var(--color-aether-yellow-100, #fff4ce)",
          dark: "#433519",
        },
      },
    },
    "aether-warning": {
      newName: "",
      description: "Fluent orange primary",
      theme: {
        aether: {
          light: "var(--color-aether-orange-500, #f7630c)",
          dark: "var(--color-aether-orange-300, #faa06b)",
        },
      },
    },
    "aether-danger-tint": {
      newName: "",
      theme: {
        aether: {
          light: "#d134381a",
          dark: "#e37d801f",
        },
      },
    },
    "aether-danger": {
      newName: "",
      description: "Fluent colorStatusDangerBackground3",
      theme: {
        aether: {
          light: "var(--color-aether-red-500, #d13438)",
          dark: "var(--color-aether-red-500, #d13438)",
        },
      },
    },
    "aether-success-tint": {
      newName: "",
      theme: {
        aether: {
          light: "#107c101a",
          dark: "#54b0541f",
        },
      },
    },
    "aether-success": {
      newName: "",
      description: "Fluent colorStatusSuccessBackground3",
      theme: {
        aether: {
          light: "var(--color-aether-emerald-600, #107c10)",
          dark: "var(--color-aether-emerald-600, #107c10)",
        },
      },
    },

    /*
     * Banner background tokens
     * Pre-baked opacity per mode so banners don't need dark: overrides.
     */
    "aether-banner-info": {
      newName: "",
      description: "Info banner background (Fluent blue tint60)",
      theme: {
        aether: {
          light: "#f3f9fd",
          dark: "#082338",
        },
      },
    },
    "aether-banner-warning": {
      newName: "",
      description: "Warning banner background (Fluent warning)",
      theme: {
        aether: {
          light: "var(--color-aether-yellow-100, #fff4ce)",
          dark: "#433519",
        },
      },
    },

    /*
     * Badge color tokens
     * Solid variants: vivid background, white text
     * Subtle variants: tinted background, darker text (flips in dark mode)
     */
    "aether-badge-red": {
      newName: "",
      description: "Red badge background (Fluent status red)",
      theme: {
        aether: {
          light: "var(--color-aether-red-500, #d13438)",
          dark: "var(--color-aether-red-500, #d13438)",
        },
      },
    },
    "aether-badge-green": {
      newName: "",
      description: "Green badge background (Fluent status green)",
      theme: {
        aether: {
          light: "var(--color-aether-emerald-600, #107c10)",
          dark: "var(--color-aether-emerald-600, #107c10)",
        },
      },
    },
    "aether-badge-orange": {
      newName: "",
      description: "Orange badge background (Fluent pumpkin primary)",
      theme: {
        aether: {
          light: "var(--color-aether-orange-650, #ca5010)",
          dark: "var(--color-aether-orange-650, #ca5010)",
        },
      },
    },
    "aether-badge-purple": {
      newName: "",
      description: "Purple badge background (Fluent purple primary)",
      theme: {
        aether: {
          light: "var(--color-aether-purple-600, #5c2e91)",
          dark: "var(--color-aether-purple-600, #5c2e91)",
        },
      },
    },
    "aether-badge-teal": {
      newName: "",
      description: "Teal badge background (Fluent teal primary)",
      theme: {
        aether: {
          light: "var(--color-aether-teal-650, #038387)",
          dark: "var(--color-aether-teal-650, #038387)",
        },
      },
    },
    "aether-badge-blue": {
      newName: "",
      description: "Blue badge background (Fluent blue primary)",
      theme: {
        aether: {
          light: "#0078d4",
          dark: "#0078d4",
        },
      },
    },
    "aether-badge-neutral": {
      newName: "",
      description: "Neutral badge background (Fluent grey40)",
      theme: {
        aether: {
          light: "var(--color-aether-grey-40, #666666)",
          dark: "var(--color-aether-grey-40, #666666)",
        },
      },
    },
    "aether-badge-inverted": {
      newName: "",
      description:
        "Inverted badge background (Fluent grey14 in light, white in dark)",
      theme: {
        aether: {
          light: "var(--color-aether-grey-14, #242424)",
          dark: "var(--color-aether-white, #ffffff)",
        },
      },
    },
  },

  /**
   * Typography tokens
   * Used with: text-{size} utilities
   * CSS variables: --text-{size}, --text-{size}--line-height
   *
   * Aligned with the Fluent 2 type ramp:
   * Caption 1 12/16, Body 1 14/20, Subtitle 2 16/22, Subtitle 1 20/28,
   * Title 3 24/32, Title 2 28/36, Title 1 32/40.
   *
   * Note: Typography is NOT theme-dependent (no light/dark mode).
   * Values are the same across color modes but may differ per theme.
   */
  typography: {
    xs: {
      newName: "",
      theme: {
        aether: "12px",
      },
    },
    "xs--line-height": {
      newName: "",
      theme: {
        aether: "16px",
      },
    },
    sm: {
      newName: "",
      theme: {
        aether: "14px",
      },
    },
    "sm--line-height": {
      newName: "",
      theme: {
        aether: "20px",
      },
    },
    base: {
      newName: "",
      theme: {
        aether: "14px",
      },
    },
    "base--line-height": {
      newName: "",
      theme: {
        aether: "20px",
      },
    },
    lg: {
      newName: "",
      theme: {
        aether: "16px",
      },
    },
    "lg--line-height": {
      newName: "",
      theme: {
        aether: "22px",
      },
    },
    xl: {
      newName: "",
      theme: {
        aether: "20px",
      },
    },
    "xl--line-height": {
      newName: "",
      theme: {
        aether: "28px",
      },
    },
    "2xl": {
      newName: "",
      theme: {
        aether: "24px",
      },
    },
    "2xl--line-height": {
      newName: "",
      theme: {
        aether: "32px",
      },
    },
    "3xl": {
      newName: "",
      theme: {
        aether: "28px",
      },
    },
    "3xl--line-height": {
      newName: "",
      theme: {
        aether: "36px",
      },
    },
    "4xl": {
      newName: "",
      theme: {
        aether: "32px",
      },
    },
    "4xl--line-height": {
      newName: "",
      theme: {
        aether: "40px",
      },
    },
  },
};

/** List of all available themes */
export const AVAILABLE_THEMES = ["aether", "fedramp"] as const;
export type AvailableTheme = (typeof AVAILABLE_THEMES)[number];
