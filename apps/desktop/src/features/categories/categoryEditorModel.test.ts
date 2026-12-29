import { describe, expect, it } from "vitest";
import type {
  ActivityCategory,
  CategoryCustomization,
  CategoryCustomizations,
  Project,
} from "@drifty/domain";
import {
  LISTED_CATEGORIES,
  LISTED_PRODUCTIVITY,
  NEW_PROJECT_KEY,
  PRODUCTIVITY_COLOR_KEY,
  addedCategoryCustomizationFrom,
  categoryCustomizationFrom,
  defaultCategoryColor,
  defaultDefinitionValue,
  defaultProductivityColor,
  definitionKey,
  descriptionChanged,
  initialSelection,
  orderedProjects,
  productivityColor,
  productivityCustomizationFrom,
  sameDefinition,
  sameProject,
  sameSelection,
  savedAddedCategoryValue,
  savedCategoryValue,
  savedProductivityValue,
  savedProjectValue,
  selectionId,
  targetsListedCard,
  textChanged,
  type DefinitionValue,
  type ProjectValue,
} from "./categoryEditorModel";

const CUSTOM_ID = "custom-abcd" as const;
const LEVEL_ID = "level-abcd" as const;

function definition(overrides: Partial<DefinitionValue> = {}): DefinitionValue {
  return {
    name: "",
    description: "",
    color: "#123456",
    productivity: "default",
    ...overrides,
  };
}

function projectValue(overrides: Partial<ProjectValue> = {}): ProjectValue {
  return {
    name: "Project",
    description: "",
    color: "#5366a3",
    ...overrides,
  };
}

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: "p1",
    name: "Project",
    description: "",
    color: "#5366a3",
    status: "active",
    anchors: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function customizationsFor(category: ActivityCategory, customization: CategoryCustomization): CategoryCustomizations {
  return { [category]: customization };
}

describe("listed definitions and keys", () => {
  it("lists every customizable category except unclassified", () => {
    expect(LISTED_CATEGORIES).toEqual([
      "workspace",
      "learning",
      "communication",
      "music",
      "game",
      "social_media",
      "entertainment",
      "shopping",
      "utility",
    ]);
    expect(LISTED_CATEGORIES).not.toContain("unknown");
  });

  it("lists the three built-in productivity labels", () => {
    expect(LISTED_PRODUCTIVITY).toEqual(["focus", "neutral", "drift"]);
  });

  it("uses new as the new-project target key", () => {
    expect(NEW_PROJECT_KEY).toBe("new");
  });

  it("maps each productivity label to its app theme color key", () => {
    expect(PRODUCTIVITY_COLOR_KEY).toEqual({
      focus: "productivityFocus",
      neutral: "productivityNeutral",
      drift: "productivityDrift",
    });
  });

  it("builds definition keys from the group and key", () => {
    expect(definitionKey({ group: "productivity", key: "focus" })).toBe("productivity:focus");
    expect(definitionKey({ group: "category", key: "learning" })).toBe("category:learning");
    expect(definitionKey({ group: "category", key: CUSTOM_ID })).toBe("category:custom-abcd");
  });

  it("builds selection ids for every group", () => {
    expect(selectionId({ group: "productivity", key: "neutral" })).toBe("productivity:neutral");
    expect(selectionId({ group: "category", key: "music" })).toBe("category:music");
    expect(selectionId({ group: "project", key: "p1" })).toBe("project:p1");
    expect(selectionId({ group: "project", key: NEW_PROJECT_KEY })).toBe("project:new");
  });

  it("compares selections by group and key", () => {
    expect(sameSelection({ group: "productivity", key: "focus" }, { group: "productivity", key: "focus" })).toBe(true);
    expect(sameSelection({ group: "category", key: "learning" }, { group: "category", key: "learning" })).toBe(true);
    expect(sameSelection({ group: "project", key: "p1" }, { group: "project", key: "p1" })).toBe(true);
    expect(sameSelection({ group: "productivity", key: "focus" }, { group: "productivity", key: "drift" })).toBe(false);
    expect(sameSelection({ group: "productivity", key: "focus" }, { group: "project", key: "focus" })).toBe(false);
  });
});

describe("targetsListedCard", () => {
  it("is false when the target names no key", () => {
    expect(targetsListedCard({ group: "productivity" })).toBe(false);
    expect(targetsListedCard({ group: "category" })).toBe(false);
    expect(targetsListedCard({ group: "project" })).toBe(false);
  });

  it("is true for productivity and project targets that name a key", () => {
    expect(targetsListedCard({ group: "productivity", key: "focus" })).toBe(true);
    expect(targetsListedCard({ group: "project", key: "p1" })).toBe(true);
    expect(targetsListedCard({ group: "project", key: NEW_PROJECT_KEY })).toBe(true);
  });

  it("lists built-in categories and does not list unclassified", () => {
    expect(targetsListedCard({ group: "category", key: "learning" })).toBe(true);
    expect(targetsListedCard({ group: "category", key: "unknown" })).toBe(false);
  });

  it("lists an added category only when it has a name and is not deleted", () => {
    expect(targetsListedCard({ group: "category", key: CUSTOM_ID }, customizationsFor(CUSTOM_ID, { name: "Reading" }))).toBe(true);
    expect(targetsListedCard({ group: "category", key: CUSTOM_ID })).toBe(false);
    expect(targetsListedCard({ group: "category", key: CUSTOM_ID }, customizationsFor(CUSTOM_ID, { description: "Words" }))).toBe(false);
    expect(targetsListedCard({ group: "category", key: CUSTOM_ID }, customizationsFor(CUSTOM_ID, { name: "" }))).toBe(false);
    expect(targetsListedCard(
      { group: "category", key: CUSTOM_ID },
      customizationsFor(CUSTOM_ID, { name: "Reading", deletedAt: "2026-02-01T00:00:00.000Z" }),
    )).toBe(false);
  });

  it("rejects a custom-shaped key that is not a valid added category id", () => {
    expect(targetsListedCard(
      { group: "category", key: "custom-x" },
      customizationsFor("custom-x", { name: "Short" }),
    )).toBe(false);
  });
});

describe("default and override colors", () => {
  it("uses each built-in category's default color and the neutral fallback for added ones", () => {
    expect(defaultCategoryColor("workspace")).toBe("#5f7f31");
    expect(defaultCategoryColor("learning")).toBe("#2f7f78");
    expect(defaultCategoryColor("communication")).toBe("#476f8f");
    expect(defaultCategoryColor("music")).toBe("#7b5ea7");
    expect(defaultCategoryColor("game")).toBe("#9a6530");
    expect(defaultCategoryColor("social_media")).toBe("#9b5b91");
    expect(defaultCategoryColor("entertainment")).toBe("#c05d48");
    expect(defaultCategoryColor("shopping")).toBe("#a1792f");
    expect(defaultCategoryColor("utility")).toBe("#66707a");
    expect(defaultCategoryColor("unknown")).toBe("#c3c0b7");
    expect(defaultCategoryColor(CUSTOM_ID)).toBe("#66707a");
  });

  it("uses each productivity label's default color", () => {
    expect(defaultProductivityColor("focus")).toBe("#4f751e");
    expect(defaultProductivityColor("neutral")).toBe("#9b968b");
    expect(defaultProductivityColor("drift")).toBe("#a34139");
  });

  it("returns normalized productivity overrides and falls back to the default", () => {
    expect(productivityColor("focus", {})).toBe("#4f751e");
    expect(productivityColor("neutral", {})).toBe("#9b968b");
    expect(productivityColor("drift", {})).toBe("#a34139");
    expect(productivityColor("focus", { productivityFocus: " #AABBCC " })).toBe("#aabbcc");
    expect(productivityColor("neutral", { productivityNeutral: "#112233" })).toBe("#112233");
    expect(productivityColor("drift", { productivityDrift: "#445566" })).toBe("#445566");
  });
});

describe("savedCategoryValue", () => {
  it("shows a built-in category with its default description and color when nothing is customized", () => {
    expect(savedCategoryValue("learning", {}, {}, "Default learning")).toEqual({
      name: "",
      description: "Default learning",
      color: "#2f7f78",
      productivity: "default",
    });
  });

  it("uses saved name, trimmed description, color override, and fixed productivity", () => {
    expect(savedCategoryValue(
      "learning",
      customizationsFor("learning", { name: "Study", description: "  Read books  ", productivity: "focus" }),
      { learning: " #AABBCC " },
      "Default learning",
    )).toEqual({
      name: "Study",
      description: "Read books",
      color: "#aabbcc",
      productivity: "focus",
    });
  });

  it("falls back to Drifty's description when the saved words are blank", () => {
    expect(savedCategoryValue(
      "learning",
      customizationsFor("learning", { description: "   " }),
      {},
      "Default learning",
    ).description).toBe("Default learning");
  });

  it("prefers an added productivity level over a stored productivity label", () => {
    expect(savedCategoryValue(
      "learning",
      customizationsFor("learning", { productivity: "focus", level: LEVEL_ID }),
      {},
      "Default learning",
    ).productivity).toBe(LEVEL_ID);
  });

  it("uses the neutral fallback or a color override for an added category", () => {
    expect(savedCategoryValue(CUSTOM_ID, {}, {}, "Added").color).toBe("#66707a");
    expect(savedCategoryValue(CUSTOM_ID, {}, { [CUSTOM_ID]: "#112233" }, "Added").color).toBe("#112233");
  });
});

describe("savedAddedCategoryValue", () => {
  it("shows an added category with empty text and fallback color when nothing is saved", () => {
    expect(savedAddedCategoryValue(CUSTOM_ID, {})).toEqual({
      name: "",
      description: "",
      color: "#66707a",
      productivity: "default",
    });
  });

  it("uses the passed fallback color when the saved entry has none", () => {
    expect(savedAddedCategoryValue(
      CUSTOM_ID,
      customizationsFor(CUSTOM_ID, { name: "Reading" }),
      " #AABBCC ",
    ).color).toBe("#aabbcc");
  });

  it("reads saved name, trimmed description, color, and productivity", () => {
    expect(savedAddedCategoryValue(
      CUSTOM_ID,
      customizationsFor(CUSTOM_ID, {
        name: "Reading",
        description: "  Long reads  ",
        color: " #112233 ",
        productivity: "drift",
      }),
    )).toEqual({
      name: "Reading",
      description: "Long reads",
      color: "#112233",
      productivity: "drift",
    });
  });

  it("trims a blank description to empty instead of falling back", () => {
    expect(savedAddedCategoryValue(
      CUSTOM_ID,
      customizationsFor(CUSTOM_ID, { name: "Reading", description: "   " }),
    ).description).toBe("");
  });

  it("prefers an added productivity level over a stored productivity label", () => {
    expect(savedAddedCategoryValue(
      CUSTOM_ID,
      customizationsFor(CUSTOM_ID, { name: "Reading", productivity: "focus", level: LEVEL_ID }),
    ).productivity).toBe(LEVEL_ID);
  });
});

describe("addedCategoryCustomizationFrom", () => {
  it("stores a new added category trimmed with the passed creation time", () => {
    expect(addedCategoryCustomizationFrom(
      definition({ name: "  Reading  ", description: "  Long reads  ", color: " #AABBCC ", productivity: "focus" }),
      undefined,
      "2026-05-01T10:00:00.000Z",
    )).toEqual({
      name: "Reading",
      description: "Long reads",
      productivity: "focus",
      color: "#aabbcc",
      createdAt: "2026-05-01T10:00:00.000Z",
    });
  });

  it("omits an empty description and default productivity", () => {
    expect(addedCategoryCustomizationFrom(
      definition({ name: "Reading", description: "   ", color: "#112233" }),
      undefined,
      "2026-05-01T10:00:00.000Z",
    )).toEqual({
      name: "Reading",
      color: "#112233",
      createdAt: "2026-05-01T10:00:00.000Z",
    });
  });

  it("stores an added productivity level as neutral plus its id", () => {
    expect(addedCategoryCustomizationFrom(
      definition({ name: "Reading", color: "#112233", productivity: LEVEL_ID }),
      undefined,
      "2026-05-01T10:00:00.000Z",
    )).toEqual({
      name: "Reading",
      productivity: "neutral",
      level: LEVEL_ID,
      color: "#112233",
      createdAt: "2026-05-01T10:00:00.000Z",
    });
  });

  it("keeps the saved creation time and deletion time", () => {
    expect(addedCategoryCustomizationFrom(
      definition({ name: "Reading", color: "#112233" }),
      { name: "Old", createdAt: "2026-01-01T00:00:00.000Z", deletedAt: "2026-02-01T00:00:00.000Z" },
      "2026-05-01T10:00:00.000Z",
    )).toEqual({
      name: "Reading",
      color: "#112233",
      createdAt: "2026-01-01T00:00:00.000Z",
      deletedAt: "2026-02-01T00:00:00.000Z",
    });
  });

  it("takes the passed creation time when the saved entry has none, without adding deletion time", () => {
    expect(addedCategoryCustomizationFrom(
      definition({ name: "Reading", color: "#112233" }),
      { name: "Old" },
      "2026-05-01T10:00:00.000Z",
    )).toEqual({
      name: "Reading",
      color: "#112233",
      createdAt: "2026-05-01T10:00:00.000Z",
    });
  });
});

describe("savedProductivityValue", () => {
  it("shows a productivity label with its default description and color when nothing is customized", () => {
    expect(savedProductivityValue("focus", {}, {}, "Default focus")).toEqual({
      name: "",
      description: "Default focus",
      color: "#4f751e",
      productivity: "default",
    });
  });

  it("uses saved name, trimmed description, and color override", () => {
    expect(savedProductivityValue(
      "neutral",
      { neutral: { name: "Calm", description: "  Rest  " } },
      { productivityNeutral: " #AABBCC " },
      "Default neutral",
    )).toEqual({
      name: "Calm",
      description: "Rest",
      color: "#aabbcc",
      productivity: "default",
    });
  });

  it("falls back to Drifty's description when the saved words are blank", () => {
    expect(savedProductivityValue(
      "drift",
      { drift: { description: "   " } },
      {},
      "Default drift",
    ).description).toBe("Default drift");
  });
});

describe("defaultDefinitionValue", () => {
  it("uses the category's default color and keeps the given description", () => {
    expect(defaultDefinitionValue({ group: "category", key: "learning" }, "Learn things")).toEqual({
      name: "",
      description: "Learn things",
      color: "#2f7f78",
      productivity: "default",
    });
    expect(defaultDefinitionValue({ group: "category", key: CUSTOM_ID }, "Added").color).toBe("#66707a");
  });

  it("uses the productivity label's default color", () => {
    expect(defaultDefinitionValue({ group: "productivity", key: "focus" }, "Focus").color).toBe("#4f751e");
    expect(defaultDefinitionValue({ group: "productivity", key: "neutral" }, "Neutral").color).toBe("#9b968b");
    expect(defaultDefinitionValue({ group: "productivity", key: "drift" }, "Drift").color).toBe("#a34139");
  });
});

describe("sameDefinition", () => {
  it("treats trimmed text and normalized colors as equal", () => {
    expect(sameDefinition(
      definition({ name: " Read ", description: " Long reads ", color: " #ABCDEF ", productivity: "focus" }),
      definition({ name: "Read", description: "Long reads", color: "#abcdef", productivity: "focus" }),
    )).toBe(true);
  });

  it("does not collapse internal whitespace", () => {
    expect(sameDefinition(
      definition({ name: "Read more", description: "Long  reads" }),
      definition({ name: "Read  more", description: "Long reads" }),
    )).toBe(false);
  });

  it("detects a change in each field", () => {
    const base = definition({ name: "Read", description: "Long reads", color: "#123456", productivity: "focus" });
    expect(sameDefinition(base, definition({ name: "Write", description: "Long reads", color: "#123456", productivity: "focus" }))).toBe(false);
    expect(sameDefinition(base, definition({ name: "Read", description: "Short reads", color: "#123456", productivity: "focus" }))).toBe(false);
    expect(sameDefinition(base, definition({ name: "Read", description: "Long reads", color: "#123457", productivity: "focus" }))).toBe(false);
    expect(sameDefinition(base, definition({ name: "Read", description: "Long reads", color: "#123456", productivity: "default" }))).toBe(false);
  });
});

describe("descriptionChanged", () => {
  it("ignores surrounding whitespace and changes to other fields", () => {
    const saved = definition({ name: "Read", description: "Long reads", color: "#123456", productivity: "focus" });
    expect(descriptionChanged(
      definition({ name: "Write", description: " Long reads ", color: "#654321", productivity: "drift" }),
      saved,
    )).toBe(false);
  });

  it("detects changed words, including case", () => {
    const saved = definition({ description: "Long reads" });
    expect(descriptionChanged(definition({ description: "Short reads" }), saved)).toBe(true);
    expect(descriptionChanged(definition({ description: "long reads" }), saved)).toBe(true);
  });
});

describe("textChanged", () => {
  it("ignores color-only changes and surrounding whitespace", () => {
    const saved = definition({ name: "Read", description: "Long reads", color: "#123456", productivity: "focus" });
    expect(textChanged(
      definition({ name: " Read ", description: " Long reads ", color: "#654321", productivity: "focus" }),
      saved,
    )).toBe(false);
  });

  it("detects changes to name, description, or productivity", () => {
    const saved = definition({ name: "Read", description: "Long reads", color: "#123456", productivity: "focus" });
    expect(textChanged(definition({ name: "Write", description: "Long reads", color: "#123456", productivity: "focus" }), saved)).toBe(true);
    expect(textChanged(definition({ name: "Read", description: "Short reads", color: "#123456", productivity: "focus" }), saved)).toBe(true);
    expect(textChanged(definition({ name: "Read", description: "Long reads", color: "#123456", productivity: "drift" }), saved)).toBe(true);
  });
});

describe("categoryCustomizationFrom", () => {
  it("returns null when the draft matches the built-in definition", () => {
    expect(categoryCustomizationFrom(
      definition({ name: "Work", description: " Deep work ", productivity: "default" }),
      "Work",
      "  Deep work  ",
    )).toBeNull();
  });

  it("returns null for whitespace-only text and the default productivity", () => {
    expect(categoryCustomizationFrom(
      definition({ name: "   ", description: "   ", productivity: "default" }),
      "Work",
      "Deep work",
    )).toBeNull();
  });

  it("keeps only the changed name", () => {
    expect(categoryCustomizationFrom(
      definition({ name: "  Focus  ", description: "Deep work", productivity: "default" }),
      "Work",
      "Deep work",
    )).toEqual({ name: "Focus" });
  });

  it("keeps a name that differs only by case from the default", () => {
    expect(categoryCustomizationFrom(
      definition({ name: "work", description: "Deep work", productivity: "default" }),
      "Work",
      "Deep work",
    )).toEqual({ name: "work" });
  });

  it("keeps only the changed description", () => {
    expect(categoryCustomizationFrom(
      definition({ name: "Work", description: "  Planning  ", productivity: "default" }),
      "Work",
      "Deep work",
    )).toEqual({ description: "Planning" });
  });

  it("keeps name, description, and a built-in productivity", () => {
    expect(categoryCustomizationFrom(
      definition({ name: "Focus", description: "Planning", productivity: "focus" }),
      "Work",
      "Deep work",
    )).toEqual({ name: "Focus", description: "Planning", productivity: "focus" });
  });

  it("stores an added productivity level as neutral plus its id", () => {
    expect(categoryCustomizationFrom(
      definition({ name: "Focus", description: "Planning", productivity: LEVEL_ID }),
      "Work",
      "Deep work",
    )).toEqual({ name: "Focus", description: "Planning", productivity: "neutral", level: LEVEL_ID });
  });
});

describe("productivityCustomizationFrom", () => {
  it("returns null when the draft matches the built-in definition", () => {
    expect(productivityCustomizationFrom(
      definition({ name: " Focus ", description: "Calm", productivity: "default" }),
      "Focus",
      "  Calm  ",
    )).toBeNull();
  });

  it("returns null for whitespace-only text and ignores productivity", () => {
    expect(productivityCustomizationFrom(
      definition({ name: "   ", description: "   ", productivity: "focus" }),
      "Focus",
      "Calm",
    )).toBeNull();
  });

  it("keeps only the changed name", () => {
    expect(productivityCustomizationFrom(
      definition({ name: "  Focus  ", description: "Calm", productivity: "default" }),
      "Work",
      "Calm",
    )).toEqual({ name: "Focus" });
  });

  it("keeps only the changed description", () => {
    expect(productivityCustomizationFrom(
      definition({ name: "Focus", description: "  Planning  ", productivity: "default" }),
      "Focus",
      "Calm",
    )).toEqual({ description: "Planning" });
  });

  it("keeps both changed fields and omits productivity", () => {
    expect(productivityCustomizationFrom(
      definition({ name: "Focus", description: "Planning", productivity: LEVEL_ID }),
      "Work",
      "Calm",
    )).toEqual({ name: "Focus", description: "Planning" });
  });
});

describe("projects", () => {
  it("reads saved project name and description and normalizes its color", () => {
    expect(savedProjectValue(project({ name: "Writing", description: "  Notes  ", color: " #ABCDEF " }))).toEqual({
      name: "Writing",
      description: "  Notes  ",
      color: "#abcdef",
    });
  });

  it("maps a legacy vivid project color to its palette slot, case-insensitively", () => {
    expect(savedProjectValue(project({ color: " #6366F1 " })).color).toBe("#5366a3");
    expect(savedProjectValue(project({ color: "#ec4899" })).color).toBe("#9b5b91");
  });

  it("treats trimmed project text and normalized colors as equal", () => {
    expect(sameProject(
      projectValue({ name: " Writing ", description: " Notes ", color: "#6366f1" }),
      projectValue({ name: "Writing", description: "Notes", color: " #5366A3 " }),
    )).toBe(true);
    expect(sameProject(
      projectValue({ name: "Writing", description: "Notes", color: "#5366a3" }),
      projectValue({ name: " Writing ", description: " Notes ", color: " #5366A3 " }),
    )).toBe(true);
    expect(sameProject(
      projectValue({ color: "#ABCDEF" }),
      projectValue({ color: "#abcdef" }),
    )).toBe(true);
  });

  it("detects a change in each project field", () => {
    const base = projectValue({ name: "Writing", description: "Notes", color: "#5366a3" });
    expect(sameProject(base, projectValue({ name: "Reading", description: "Notes", color: "#5366a3" }))).toBe(false);
    expect(sameProject(base, projectValue({ name: "Writing", description: "Plans", color: "#5366a3" }))).toBe(false);
    expect(sameProject(base, projectValue({ name: "Writing", description: "Notes", color: "#476f8f" }))).toBe(false);
  });

  it("separates active projects from archived ones, preserving each order", () => {
    const projects = [
      project({ id: "archived-1", status: "archived" }),
      project({ id: "active-1" }),
      project({ id: "archived-2", status: "archived" }),
      project({ id: "active-2" }),
    ];
    const ordered = orderedProjects(projects);
    expect(ordered.active.map((item) => item.id)).toEqual(["active-1", "active-2"]);
    expect(ordered.archived.map((item) => item.id)).toEqual(["archived-1", "archived-2"]);
  });

  it("handles empty and single-status project lists", () => {
    expect(orderedProjects([])).toEqual({ active: [], archived: [] });
    expect(orderedProjects([project({ id: "active-1" })]).active.map((item) => item.id)).toEqual(["active-1"]);
    expect(orderedProjects([project({ id: "active-1" })]).archived).toEqual([]);
    expect(orderedProjects([project({ id: "archived-1", status: "archived" })]).active).toEqual([]);
    expect(orderedProjects([project({ id: "archived-1", status: "archived" })]).archived.map((item) => item.id)).toEqual(["archived-1"]);
  });
});

describe("initialSelection", () => {
  it("opens productivity on the requested label or the first one", () => {
    expect(initialSelection({ group: "productivity", key: "drift" }, [], false)).toEqual({
      group: "productivity",
      key: "drift",
    });
    expect(initialSelection({ group: "productivity" }, [], false)).toEqual({
      group: "productivity",
      key: "focus",
    });
  });

  it("opens a listed built-in or added category", () => {
    expect(initialSelection({ group: "category", key: "learning" }, [], false)).toEqual({
      group: "category",
      key: "learning",
    });
    expect(initialSelection(
      { group: "category", key: CUSTOM_ID },
      [],
      false,
      customizationsFor(CUSTOM_ID, { name: "Reading" }),
    )).toEqual({ group: "category", key: CUSTOM_ID });
  });

  it("falls back to workspace for unclassified, missing, unnamed, or deleted categories", () => {
    expect(initialSelection({ group: "category", key: "unknown" }, [], false)).toEqual({
      group: "category",
      key: "workspace",
    });
    expect(initialSelection({ group: "category" }, [], false)).toEqual({
      group: "category",
      key: "workspace",
    });
    expect(initialSelection({ group: "category", key: CUSTOM_ID }, [], false)).toEqual({
      group: "category",
      key: "workspace",
    });
    expect(initialSelection(
      { group: "category", key: CUSTOM_ID },
      [],
      false,
      customizationsFor(CUSTOM_ID, { description: "Words" }),
    )).toEqual({ group: "category", key: "workspace" });
    expect(initialSelection(
      { group: "category", key: CUSTOM_ID },
      [],
      false,
      customizationsFor(CUSTOM_ID, { name: "Reading", deletedAt: "2026-02-01T00:00:00.000Z" }),
    )).toEqual({ group: "category", key: "workspace" });
  });

  it("opens a named new-project draft", () => {
    expect(initialSelection(
      { group: "project", key: NEW_PROJECT_KEY },
      [project({ id: "p1" })],
      true,
    )).toEqual({ group: "project", key: NEW_PROJECT_KEY });
  });

  it("opens the requested project whether it is active or archived", () => {
    const projects = [project({ id: "p1" }), project({ id: "p2", status: "archived" })];
    expect(initialSelection({ group: "project", key: "p1" }, projects, true)).toEqual({ group: "project", key: "p1" });
    expect(initialSelection({ group: "project", key: "p2" }, projects, true)).toEqual({ group: "project", key: "p2" });
  });

  it("falls back to the first active project", () => {
    const projects = [
      project({ id: "archived-1", status: "archived" }),
      project({ id: "active-1" }),
      project({ id: "active-2" }),
    ];
    expect(initialSelection({ group: "project", key: "missing" }, projects, true)).toEqual({
      group: "project",
      key: "active-1",
    });
    expect(initialSelection({ group: "project", key: "" }, projects, true)).toEqual({
      group: "project",
      key: "active-1",
    });
    expect(initialSelection({ group: "project" }, projects, true)).toEqual({
      group: "project",
      key: "active-1",
    });
  });

  it("falls back to the first project when none are active", () => {
    const projects = [
      project({ id: "archived-1", status: "archived" }),
      project({ id: "archived-2", status: "archived" }),
    ];
    expect(initialSelection({ group: "project" }, projects, true)).toEqual({
      group: "project",
      key: "archived-1",
    });
  });

  it("falls back to a new-project draft when there are no projects", () => {
    expect(initialSelection({ group: "project" }, [], true)).toEqual({
      group: "project",
      key: NEW_PROJECT_KEY,
    });
    expect(initialSelection({ group: "project", key: "missing" }, [], true)).toEqual({
      group: "project",
      key: NEW_PROJECT_KEY,
    });
  });

  it("falls back to categories when projects are hidden", () => {
    const projects = [project({ id: "p1" })];
    expect(initialSelection({ group: "project", key: "p1" }, projects, false)).toEqual({
      group: "category",
      key: "workspace",
    });
    expect(initialSelection({ group: "project", key: NEW_PROJECT_KEY }, projects, false)).toEqual({
      group: "category",
      key: "workspace",
    });
  });
});
