import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(
  new URL("./styles/onboarding-designcode-reference.css", import.meta.url),
  "utf8",
);
const promoAuthStyles = readFileSync(
  new URL("./styles/onboarding-promo-auth.css", import.meta.url),
  "utf8",
);

describe("onboarding design-code accessibility styles", () => {
  it("keeps an explicit keyboard focus ring on every custom interactive control", () => {
    const focusBlock = styles.match(/\/\* Keep keyboard focus deterministic[\s\S]*?\n\}/)?.[0] ?? "";

    expect(focusBlock).toContain(".dc-onb-primary");
    expect(focusBlock).toContain(".dc-onb-input:not(.dc-onb-textarea)");
    expect(focusBlock).toContain(".dc-onb-setup-card");
    expect(focusBlock).toContain(".dc-onb-toggle");
    expect(focusBlock).toContain(":focus-visible");
    expect(focusBlock).toContain("outline: 2px solid var(--dc-onb-accent)");
    expect(focusBlock).toContain("outline-offset: 2px");
  });

  it("uses the operating-system highlight color in forced-colors mode", () => {
    const forcedColorsBlock = styles.slice(styles.indexOf("@media (forced-colors: active)"));

    expect(forcedColorsBlock).toContain("outline-color: Highlight");
    expect(forcedColorsBlock).toContain(".dc-onb-textarea:focus-visible");
    expect(forcedColorsBlock).toContain("border: 1px solid ButtonText");
    expect(forcedColorsBlock).toContain("background: ButtonFace");
    expect(forcedColorsBlock).toContain("color: ButtonText");
  });

  it("keeps the data review cards on a dark surface behind their light text", () => {
    const darkDataCardRule = styles.match(/:root\[data-theme="dark"\] \.dc-onb-data-card(?=\s*[,\{])[^{}]*\{([^}]*)\}/)?.[1] ?? "";

    expect(darkDataCardRule).toContain("background: var(--dc-onb-raised);");
  });

  it("gives the Pro pass email form a dark field and a full-width password", () => {
    const darkField = promoAuthStyles.match(/:root\[data-theme="dark"\] \.promo-auth-screen__email-form \.auth-modal__field input \{([^}]*)\}/)?.[1] ?? "";
    const field = promoAuthStyles.match(/\n\.promo-auth-screen__email-form \.auth-modal__field input \{([^}]*)\}/)?.[1] ?? "";
    const password = promoAuthStyles.match(/\.promo-auth-screen__email-form \.auth-modal__password-control input \{([^}]*)\}/)?.[1] ?? "";

    expect(darkField).toContain("background: var(--dc-onb-raised);");
    expect(field).toContain("width: 100%;");
    expect(password).toContain("padding-right: 2.5rem;");
  });

  it("redefines the success green and failure wash for the dark theme", () => {
    const lightTokens = styles.match(/\n\.onboarding-screen\.dc-onboarding-screen \{([^}]*)\}/)?.[1] ?? "";
    const darkTokens = styles.match(/:root\[data-theme="dark"\] \.onboarding-screen\.dc-onboarding-screen \{([^}]*)\}/)?.[1] ?? "";
    const darkWarnText = styles.match(/(?:\n:root\[data-theme="dark"\][^,{]*,)+\n:root\[data-theme="dark"\] \.dc-onb-devices__button--danger \{[^}]*\}/)?.[0] ?? "";

    expect(lightTokens).toContain("--dc-onb-success: #17774d;");
    expect(darkTokens).toContain("--dc-onb-success: #4cb584;");
    expect(darkTokens).toContain("--dc-onb-warn-soft: #2e1a18;");
    expect(styles).not.toMatch(/color: #1f8a5b;/);
    for (const selector of [
      ".dc-onb-account__callback--failed",
      ".dc-onb-account__delete-guest button",
      '.dc-onb-ready-line strong[data-tone="warn"]',
      ".dc-onb-local-card__tier--blocked",
      ".dc-onb-setup-card__badge--warn",
    ]) {
      expect(darkWarnText).toContain(selector);
    }
    expect(darkWarnText).toContain("color: #e8877a;");
  });

  it("keeps progress dots circular while animating with composited transforms", () => {
    const dotBlock = styles.match(/\.dc-onb-card \.dc-onb-dot::before \{[\s\S]*?\n\}/)?.[0] ?? "";
    const activeDotBlock = styles.match(/\.dc-onb-card \.dc-onb-dot--active::before \{[\s\S]*?\n\}/)?.[0] ?? "";

    expect(dotBlock).toContain("transform: scale(0.8333)");
    expect(dotBlock).toContain("transition: transform");
    expect(dotBlock).toContain("var(--dc-onb-text) 18%");
    expect(dotBlock).not.toContain("transition: width");
    expect(activeDotBlock).toContain("transform: scale(1.1667)");
    expect(activeDotBlock).not.toContain("scaleX");
  });

  it("keeps the work description field visually quiet while typing", () => {
    const textareaFocusBlock = styles.match(/\.dc-onb-textarea:focus \{[\s\S]*?\n\}/)?.[0] ?? "";

    expect(textareaFocusBlock).toContain("box-shadow: none");
    expect(textareaFocusBlock).toContain("caret-color: var(--dc-onb-accent)");
    expect(textareaFocusBlock).not.toContain("outline:");
  });
});
