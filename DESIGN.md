---
name: Moodeng Credit
description: Privacy-safe mobile P2P credit with soft fintech clarity.
colors:
  primary-lavender: "#8336F0"
  primary-purple: "#6010D2"
  primary-deep: "#1C053D"
  heading: "#040033"
  surface: "#FDFCFD"
  surface-muted: "#F8F4FC"
  lavender-bg: "#F3E8FF"
  lavender-border: "#E7D8FF"
  text-muted: "#70617F"
  text-soft: "#4D4359"
  success-bg: "#EDFFF4"
  success: "#0D7A3C"
  reward-green: "#34D981"
  warning-bg: "#FFF8E1"
  warning: "#A24A00"
  danger-bg: "#FFF0F2"
  danger: "#B60413"
typography:
  display:
    fontFamily: "SF Pro Display, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "34px"
    fontWeight: 590
    lineHeight: 1.08
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "SF Pro Display, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "28px"
    fontWeight: 590
    lineHeight: 1.2
    letterSpacing: "-0.04em"
  title:
    fontFamily: "SF Pro Display, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "18px"
    fontWeight: 590
    lineHeight: 1.2
    letterSpacing: "-0.04em"
  body:
    fontFamily: "SF Pro Display, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: "24px"
    letterSpacing: "-0.02em"
  label:
    fontFamily: "SF Pro Display, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "12px"
    fontWeight: 590
    lineHeight: "18px"
    letterSpacing: "-0.02em"
rounded:
  xs: "8px"
  sm: "10px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  pill: "500px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  xxl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary-purple}"
    textColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "14px 20px"
  button-secondary:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.primary-purple}"
    rounded: "{rounded.lg}"
    padding: "14px 20px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.heading}"
    rounded: "{rounded.xl}"
    padding: "20px"
  chip-selected:
    backgroundColor: "{colors.lavender-bg}"
    textColor: "{colors.primary-purple}"
    rounded: "{rounded.pill}"
    padding: "8px 12px"
---

# Design System: Moodeng Credit

<!-- impeccable:design-map -->
Name: Moodeng Credit
Colors: primary-lavender #8336F0, primary-purple #6010D2, primary-deep #1C053D, heading #040033, surface #FDFCFD, surface-muted #F8F4FC, lavender-bg #F3E8FF, lavender-border #E7D8FF, text-muted #70617F, text-soft #4D4359, success-bg #EDFFF4 (+6 more in the frontmatter)
Fonts: SF Pro Display (display, headline, title, body, label)
Type sizes: display 34px, headline 28px, title 18px, body 16px, label 12px
Spacing: xs 4px, sm 8px, md 12px, lg 16px, xl 20px, xxl 24px
Radius: xs 8px, sm 10px, md 12px, lg 16px, xl 20px, pill 500px
North Star: "Soft Credit Control"
Rules:
- The Purple Means Action Rule. Purple should identify tappable primary intent or selected state.
- The State Color Rule. Green means completed or verified, yellow means review or caution, red means overdue, blocked, defaulted, or destructive.
- The Readable First Rule. If a button, badge, or row title wraps awkwardly, reduce density or change layout before shrinking text below readable mobile sizes.
- The No Fake Emphasis Rule. Do not make every control bold.
- The Flat Until Needed Rule. Financial content should be flat and stable.
Elevation:
- Card Shadow: 0px 2px 4px rgba(27, 28, 29, 0.04)
- Navigation Shadow: 0px 4px 40.8px rgba(0, 0, 0, 0.08)
- Sheet Shadow: 0 24px 80px rgba(44, 19, 82, 0.18)
Don't:
- Don't make client-facing financial screens heavy dark mode unless explicitly requested for that surface.
- Don't use neon crypto styling, glassmorphism, generic SaaS gradient blobs, or decorative orbs.
- Don't call borrowers safe, approved, low risk, worthy, deserving, guaranteed, or likely to repay.
- Don't change the Reputation Milestones row structure casually.
- Don't hide primary actions below oversized decoration.
Do:
- Do keep borrower and lender screens mobile-first with readable tap targets.
- Do use Moodeng Purple for primary actions and selected states.
- Do show Trust Points as borrower milestone progress and IOU Points as lender contribution.
- Do show concrete reward previews when a reward is visual, such as avatar rings.
- Do keep borrower context practical and non-personal.
- Do pair state color with text or icon meaning.
Components (4): Buttons, Chips, Navigation, Milestones and Rewards
Full: .impeccable/design-full.md (read a section when you need its detail)
