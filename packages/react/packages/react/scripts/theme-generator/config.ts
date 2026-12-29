/**
 * Notploy Theme Configuration
 *
 * Single source of truth for all semantic color tokens and typography.
 * This config is used to generate:
 * - theme-notploy.css (base theme)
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
    "notploy-default": {
      newName: "",
      description: "Fluent colorNeutralForeground1",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-14, #242424)",
          dark: "var(--color-notploy-white, #ffffff)",
        },
      },
    },
    "notploy-inverse": {
      newName: "",
      theme: {
        notploy: {
          light: "var(--color-notploy-white, #ffffff)",
          dark: "var(--color-notploy-grey-14, #242424)",
        },
      },
    },
    "notploy-strong": {
      newName: "",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-10, #1a1a1a)",
          dark: "var(--color-notploy-white, #ffffff)",
        },
      },
    },
    "notploy-subtle": {
      newName: "",
      description: "Fluent colorNeutralForeground3",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-38, #616161)",
          dark: "var(--color-notploy-grey-68, #adadad)",
        },
      },
    },
    "notploy-inactive": {
      newName: "",
      description: "Fluent colorNeutralForegroundDisabled",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-74, #bdbdbd)",
          dark: "var(--color-notploy-grey-36, #5c5c5c)",
        },
      },
    },
    "notploy-placeholder": {
      newName: "",
      description: "Fluent colorNeutralForeground4",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-44, #707070)",
          dark: "var(--color-notploy-grey-60, #999999)",
        },
      },
    },
    "notploy-brand": {
      newName: "",
      description: "Teams brand foreground (Fluent colorBrandForeground1)",
      theme: {
        notploy: {
          light: "var(--color-notploy-brand-80, #5b5fc7)",
          dark: "var(--color-notploy-brand-100, #7f85f5)",
        },
      },
    },
    "notploy-link": {
      newName: "",
      description: "Fluent colorBrandForegroundLink (Teams brand)",
      theme: {
        notploy: {
          light: "var(--color-notploy-brand-70, #4f52b2)",
          dark: "var(--color-notploy-brand-100, #7f85f5)",
        },
      },
    },
    "notploy-info": {
      newName: "",
      description: "Fluent blue informational foreground",
      theme: {
        notploy: {
          light: "#005a9e",
          dark: "#479ef5",
        },
      },
    },
    "notploy-success": {
      newName: "",
      description: "Fluent colorStatusSuccessForeground1",
      theme: {
        notploy: {
          light: "var(--color-notploy-emerald-700, #0e700e)",
          dark: "var(--color-notploy-emerald-400, #54b054)",
        },
      },
    },
    "notploy-danger": {
      newName: "",
      description: "Fluent colorStatusDangerForeground1",
      theme: {
        notploy: {
          light: "var(--color-notploy-red-700, #bc2f32)",
          dark: "var(--color-notploy-red-400, #e37d80)",
        },
      },
    },
    "notploy-warning": {
      newName: "",
      description: "Fluent warning foreground",
      theme: {
        notploy: {
          light: "#bc4b09",
          dark: "var(--color-notploy-orange-300, #faa06b)",
        },
      },
    },

    /*
     * Badge text color tokens
     * Subtle variants need colored text; inverted needs flipping text
     */
    "notploy-badge-orange-subtle": {
      newName: "",
      description: "Text color for subtle orange badge",
      theme: {
        notploy: {
          light: "var(--color-notploy-orange-800, #8a3707)",
          dark: "var(--color-notploy-orange-200, #fdcfb4)",
        },
      },
    },
    "notploy-badge-teal-subtle": {
      newName: "",
      description: "Text color for subtle teal badge",
      theme: {
        notploy: {
          light: "var(--color-notploy-teal-800, #02494c)",
          dark: "var(--color-notploy-teal-200, #9bd9db)",
        },
      },
    },
    "notploy-badge-neutral-subtle": {
      newName: "",
      description: "Text color for subtle neutral badge",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-26, #424242)",
          dark: "var(--color-notploy-grey-84, #d6d6d6)",
        },
      },
    },
    "notploy-badge-inverted": {
      newName: "",
      description:
        "Text color for inverted badge (white in light, black in dark)",
      theme: {
        notploy: {
          light: "var(--color-notploy-white, #ffffff)",
          dark: "var(--color-notploy-black, #000000)",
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
    "notploy-canvas": {
      newName: "",
      description: "Fluent colorNeutralBackground2",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-98, #fafafa)",
          dark: "var(--color-notploy-grey-14, #242424)",
        },
        fedramp: {
          light: "#5b697c",
          dark: "#5b697c",
        },
      },
    },
    "notploy-elevated": {
      newName: "",
      description: "Fluent elevated/card surface",
      theme: {
        notploy: {
          light: "var(--color-notploy-white, #ffffff)",
          dark: "var(--color-notploy-grey-20, #333333)",
        },
      },
    },
    "notploy-recessed": {
      newName: "",
      description: "Fluent colorNeutralBackground3",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-96, #f5f5f5)",
          dark: "var(--color-notploy-grey-12, #1f1f1f)",
        },
      },
    },
    "notploy-base": {
      newName: "",
      description: "Fluent colorNeutralBackground1",
      theme: {
        notploy: {
          light: "var(--color-notploy-white, #ffffff)",
          dark: "var(--color-notploy-grey-16, #292929)",
        },
        fedramp: {
          light: "#5b697c",
          dark: "#5b697c",
        },
      },
    },
    "notploy-tint": {
      newName: "",
      description: "Fluent subtle background hover",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-96, #f5f5f5)",
          dark: "var(--color-notploy-grey-22, #383838)",
        },
      },
    },
    "notploy-contrast": {
      newName: "",
      description: "Fluent colorNeutralBackgroundInverted",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-16, #292929)",
          dark: "var(--color-notploy-white, #ffffff)",
        },
      },
    },
    "notploy-overlay": {
      newName: "",
      theme: {
        notploy: {
          light: "var(--color-notploy-white, #ffffff)",
          dark: "var(--color-notploy-grey-16, #292929)",
        },
      },
    },
    "notploy-control": {
      newName: "",
      description: "Input and control surface",
      theme: {
        notploy: {
          light: "var(--color-notploy-white, #ffffff)",
          dark: "var(--color-notploy-grey-16, #292929)",
        },
      },
    },
    "notploy-interact": {
      newName: "",
      description: "Fluent pressed/selected neutral surface",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-88, #e0e0e0)",
          dark: "var(--color-notploy-grey-24, #3d3d3d)",
        },
      },
    },
    "notploy-fill": {
      newName: "",
      description: "Fluent neutral fill",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-90, #e6e6e6)",
          dark: "var(--color-notploy-grey-20, #333333)",
        },
      },
    },
    "notploy-fill-hover": {
      newName: "",
      description: "Fluent neutral fill hover",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-96, #f5f5f5)",
          dark: "var(--color-notploy-grey-22, #383838)",
        },
      },
    },
    "notploy-brand": {
      newName: "",
      description: "Fluent colorBrandBackground (Teams brand[80]/[70])",
      theme: {
        notploy: {
          light: "var(--color-notploy-brand-80, #5b5fc7)",
          dark: "var(--color-notploy-brand-70, #4f52b2)",
        },
      },
    },
    "notploy-brand-hover": {
      newName: "",
      description: "Fluent colorBrandBackgroundHover (Teams brand[70]/[80])",
      theme: {
        notploy: {
          light: "var(--color-notploy-brand-70, #4f52b2)",
          dark: "var(--color-notploy-brand-80, #5b5fc7)",
        },
      },
    },
    "notploy-brand-subtle": {
      newName: "",
      description: "Fluent colorBrandBackground2 (Teams brand[160]/[20])",
      theme: {
        notploy: {
          light: "var(--color-notploy-brand-160, #e8ebfa)",
          dark: "var(--color-notploy-brand-20, #2f2f4a)",
        },
      },
    },
    "notploy-line": {
      newName: "",
      description: "Fluent colorNeutralStroke2",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-88, #e0e0e0)",
          dark: "var(--color-notploy-grey-32, #525252)",
        },
      },
    },
    "notploy-hairline": {
      newName: "",
      description: "Fluent colorNeutralStroke3",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-94, #f0f0f0)",
          dark: "var(--color-notploy-grey-24, #3d3d3d)",
        },
        fedramp: {
          light: "#c8d4e5",
          dark: "#c8d4e5",
        },
      },
    },
    "notploy-focus": {
      newName: "",
      description: "Fluent colorStrokeFocus2",
      theme: {
        notploy: {
          light: "var(--color-notploy-black, #000000)",
          dark: "var(--color-notploy-white, #ffffff)",
        },
      },
    },
    "notploy-shadow-edge": {
      newName: "",
      description: "Fluent shadow key color",
      theme: {
        notploy: {
          light: "rgba(0, 0, 0, 0.14)",
          dark: "rgba(0, 0, 0, 0.28)",
        },
      },
    },
    "notploy-shadow-drop": {
      newName: "",
      description: "Fluent shadow ambient color",
      theme: {
        notploy: {
          light: "rgba(0, 0, 0, 0.12)",
          dark: "rgba(0, 0, 0, 0.24)",
        },
      },
    },
    "notploy-arrow-edge": {
      newName: "",
      description:
        "Arrow border edge fill for popover/tooltip arrows (visible in light mode). Matches the popup outline.",
      theme: {
        notploy: {
          light: "rgba(0, 0, 0, 0.1)",
          dark: "transparent",
        },
      },
    },
    "notploy-arrow-stroke": {
      newName: "",
      description:
        "Arrow border stroke fill for popover/tooltip arrows (visible in dark mode). Matches the popup outline.",
      theme: {
        notploy: {
          light: "transparent",
          dark: "var(--color-notploy-grey-32, #525252)",
        },
      },
    },
    "notploy-info-tint": {
      newName: "",
      theme: {
        notploy: {
          light: "#0078d414",
          dark: "#479ef526",
        },
      },
    },
    "notploy-info": {
      newName: "",
      description: "Fluent blue primary",
      theme: {
        notploy: {
          light: "#0078d4",
          dark: "#479ef5",
        },
      },
    },
    "notploy-warning-tint": {
      newName: "",
      description: "Fluent warning background (light #fff4ce, dark #433519)",
      theme: {
        notploy: {
          light: "var(--color-notploy-yellow-100, #fff4ce)",
          dark: "#433519",
        },
      },
    },
    "notploy-warning": {
      newName: "",
      description: "Fluent orange primary",
      theme: {
        notploy: {
          light: "var(--color-notploy-orange-500, #f7630c)",
          dark: "var(--color-notploy-orange-300, #faa06b)",
        },
      },
    },
    "notploy-danger-tint": {
      newName: "",
      theme: {
        notploy: {
          light: "#d134381a",
          dark: "#e37d801f",
        },
      },
    },
    "notploy-danger": {
      newName: "",
      description: "Fluent colorStatusDangerBackground3",
      theme: {
        notploy: {
          light: "var(--color-notploy-red-500, #d13438)",
          dark: "var(--color-notploy-red-500, #d13438)",
        },
      },
    },
    "notploy-success-tint": {
      newName: "",
      theme: {
        notploy: {
          light: "#107c101a",
          dark: "#54b0541f",
        },
      },
    },
    "notploy-success": {
      newName: "",
      description: "Fluent colorStatusSuccessBackground3",
      theme: {
        notploy: {
          light: "var(--color-notploy-emerald-600, #107c10)",
          dark: "var(--color-notploy-emerald-600, #107c10)",
        },
      },
    },

    /*
     * Banner background tokens
     * Pre-baked opacity per mode so banners don't need dark: overrides.
     */
    "notploy-banner-info": {
      newName: "",
      description: "Info banner background (Fluent blue tint60)",
      theme: {
        notploy: {
          light: "#f3f9fd",
          dark: "#082338",
        },
      },
    },
    "notploy-banner-warning": {
      newName: "",
      description: "Warning banner background (Fluent warning)",
      theme: {
        notploy: {
          light: "var(--color-notploy-yellow-100, #fff4ce)",
          dark: "#433519",
        },
      },
    },

    /*
     * Badge color tokens
     * Solid variants: vivid background, white text
     * Subtle variants: tinted background, darker text (flips in dark mode)
     */
    "notploy-badge-red": {
      newName: "",
      description: "Red badge background (Fluent status red)",
      theme: {
        notploy: {
          light: "var(--color-notploy-red-500, #d13438)",
          dark: "var(--color-notploy-red-500, #d13438)",
        },
      },
    },
    "notploy-badge-green": {
      newName: "",
      description: "Green badge background (Fluent status green)",
      theme: {
        notploy: {
          light: "var(--color-notploy-emerald-600, #107c10)",
          dark: "var(--color-notploy-emerald-600, #107c10)",
        },
      },
    },
    "notploy-badge-orange": {
      newName: "",
      description: "Orange badge background (Fluent pumpkin primary)",
      theme: {
        notploy: {
          light: "var(--color-notploy-orange-650, #ca5010)",
          dark: "var(--color-notploy-orange-650, #ca5010)",
        },
      },
    },
    "notploy-badge-purple": {
      newName: "",
      description: "Purple badge background (Fluent purple primary)",
      theme: {
        notploy: {
          light: "var(--color-notploy-purple-600, #5c2e91)",
          dark: "var(--color-notploy-purple-600, #5c2e91)",
        },
      },
    },
    "notploy-badge-teal": {
      newName: "",
      description: "Teal badge background (Fluent teal primary)",
      theme: {
        notploy: {
          light: "var(--color-notploy-teal-650, #038387)",
          dark: "var(--color-notploy-teal-650, #038387)",
        },
      },
    },
    "notploy-badge-blue": {
      newName: "",
      description: "Blue badge background (Fluent blue primary)",
      theme: {
        notploy: {
          light: "#0078d4",
          dark: "#0078d4",
        },
      },
    },
    "notploy-badge-neutral": {
      newName: "",
      description: "Neutral badge background (Fluent grey40)",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-40, #666666)",
          dark: "var(--color-notploy-grey-40, #666666)",
        },
      },
    },
    "notploy-badge-inverted": {
      newName: "",
      description:
        "Inverted badge background (Fluent grey14 in light, white in dark)",
      theme: {
        notploy: {
          light: "var(--color-notploy-grey-14, #242424)",
          dark: "var(--color-notploy-white, #ffffff)",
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
        notploy: "12px",
      },
    },
    "xs--line-height": {
      newName: "",
      theme: {
        notploy: "16px",
      },
    },
    sm: {
      newName: "",
      theme: {
        notploy: "14px",
      },
    },
    "sm--line-height": {
      newName: "",
      theme: {
        notploy: "20px",
      },
    },
    base: {
      newName: "",
      theme: {
        notploy: "14px",
      },
    },
    "base--line-height": {
      newName: "",
      theme: {
        notploy: "20px",
      },
    },
    lg: {
      newName: "",
      theme: {
        notploy: "16px",
      },
    },
    "lg--line-height": {
      newName: "",
      theme: {
        notploy: "22px",
      },
    },
    xl: {
      newName: "",
      theme: {
        notploy: "20px",
      },
    },
    "xl--line-height": {
      newName: "",
      theme: {
        notploy: "28px",
      },
    },
    "2xl": {
      newName: "",
      theme: {
        notploy: "24px",
      },
    },
    "2xl--line-height": {
      newName: "",
      theme: {
        notploy: "32px",
      },
    },
    "3xl": {
      newName: "",
      theme: {
        notploy: "28px",
      },
    },
    "3xl--line-height": {
      newName: "",
      theme: {
        notploy: "36px",
      },
    },
    "4xl": {
      newName: "",
      theme: {
        notploy: "32px",
      },
    },
    "4xl--line-height": {
      newName: "",
      theme: {
        notploy: "40px",
      },
    },
  },
};

/** List of all available themes */
export const AVAILABLE_THEMES = ["notploy", "fedramp"] as const;
export type AvailableTheme = (typeof AVAILABLE_THEMES)[number];
