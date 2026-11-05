// Colours meet WCAG AA contrast for text on their backgrounds.
export const colors = {
    brand: "#0F766E",
    brandDark: "#115E59",
    brandSoft: "#CCFBF1",
    danger: "#B91C1C",
    dangerStrong: "#DC2626",
    dangerSoft: "#FEE2E2",
    warning: "#92400E",
    warningSoft: "#FEF3C7",
    success: "#166534",
    successSoft: "#DCFCE7",
    info: "#1E40AF",
    infoSoft: "#DBEAFE",
    text: "#111827",
    muted: "#4B5563",
    subtle: "#6B7280",
    border: "#D1D5DB",
    surface: "#FFFFFF",
    background: "#F3F4F6",
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };

// Android's minimum touch target is 48dp (iOS 44pt); use 48 everywhere.
export const TOUCH = 48;

export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };

export const toneColors = {
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    success: { bg: colors.successSoft, fg: colors.success },
    info: { bg: colors.infoSoft, fg: colors.info },
};
