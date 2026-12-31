/** One made-up week of a small studio, drawn behind the beta request form. No real person, client or project. */
import { shiftIsoDate } from "@drifty/domain";

import type { TeamWeekSubmission } from "./teamConfirmedTime";
import type { TeamFocusDataset } from "./teamFocusModel";
import type { TeamDirectoryMember, TeamMemberProjectDay, TeamProject } from "./teamTypes";

const PROJECTS = [
  { id: "app", color: "#55679e", billable: true, en: "Café app redesign", ko: "카페 앱 리뉴얼" },
  { id: "clinic", color: "#5b7a3d", billable: true, en: "Clinic booking site", ko: "병원 예약 사이트" },
  { id: "store", color: "#b8873b", billable: true, en: "Online store upkeep", ko: "쇼핑몰 운영" },
  { id: "film", color: "#a8573f", billable: true, en: "Brand film", ko: "브랜드 영상" },
  { id: "pitch", color: "#8a5a83", billable: false, en: "New proposals", ko: "신규 제안" },
  { id: "inside", color: "#6f7c86", billable: false, en: "Internal", ko: "내부 회의" },
] as const;
type ProjectId = typeof PROJECTS[number]["id"];
type Day = Partial<Readonly<Record<ProjectId, number>>>;

/** Minutes a person sent, Monday first. */
const PEOPLE: readonly { readonly en: readonly [string, string]; readonly ko: readonly [string, string]; readonly week: readonly Day[] }[] = [
  { en: ["Claire Novak", "Producer"], ko: ["김서연", "PM"], week: [{ app: 96, clinic: 82, inside: 74, pitch: 48 }, { app: 131, clinic: 64, store: 37, inside: 41 }, { clinic: 118, app: 52, pitch: 126 }, { app: 88, clinic: 71, store: 46, inside: 63 }, { app: 57, pitch: 94, inside: 82 }] },
  { en: ["Daniel Osei", "Product designer"], ko: ["박지훈", "프로덕트 디자이너"], week: [{ app: 284, inside: 47 }, { app: 337, pitch: 28 }, { app: 301, clinic: 56 }, { app: 268, inside: 38 }, { app: 219, pitch: 63 }] },
  { en: ["Emma Lindqvist", "Designer"], ko: ["이하은", "디자이너"], week: [{ clinic: 243, inside: 44 }, { clinic: 296, store: 52 }, {}, { clinic: 271, store: 68 }, { clinic: 187, store: 91, inside: 36 }] },
  { en: ["Hugo Marques", "Engineer"], ko: ["정민재", "개발자"], week: [{ app: 312, inside: 42 }, { app: 358 }, { app: 326, store: 41 }, { app: 374 }, { app: 247, inside: 58 }, { app: 73 }] },
  { en: ["Leah Brandt", "Engineer"], ko: ["최유진", "개발자"], week: [{ clinic: 288, inside: 43 }, { clinic: 341 }, { clinic: 317, app: 34 }, { clinic: 229, store: 97 }, { clinic: 264, inside: 51 }] },
  { en: ["Marco Bellini", "Video editor"], ko: ["한도윤", "영상 편집"], week: [{ film: 266, inside: 39 }, { film: 352 }, { film: 381 }, { film: 294, pitch: 47 }, { film: 208 }, {}, { film: 86 }] },
  { en: ["Priya Raman", "Store manager"], ko: ["오수빈", "운영 매니저"], week: [{ store: 231, inside: 46 }, { store: 187, clinic: 74 }, { store: 254 }, { store: 213, film: 58 }, { store: 176, inside: 49 }] },
  { en: ["Tom Whitaker", "Copywriter"], ko: ["윤태오", "카피라이터"], week: [{ pitch: 143, film: 62 }, { app: 97, pitch: 88 }, { film: 134, clinic: 53 }, { pitch: 172 }, { app: 68, film: 79 }] },
];

export type TeamBetaSample = { readonly dataset: TeamFocusDataset; readonly projects: readonly TeamProject[]; readonly submissions: readonly TeamWeekSubmission[]; readonly previousSeconds: number };

export function teamBetaSample(weekStart: string, korean: boolean): TeamBetaSample {
  const language = korean ? "ko" : "en";
  const at = shiftIsoDate(weekStart, 7) + "T09:00:00.000Z";
  const members = PEOPLE.map((person, index): TeamDirectoryMember => ({ member_key: "sample-" + index, display_name: person[language][0], role_label: person[language][1], membership_role: "member", group_id: null, is_self: false, weekly_goal_seconds: null }));
  const projectDays = PEOPLE.flatMap((person, index) => person.week.flatMap((day, offset) => Object.entries(day).map(([project, minutes]): TeamMemberProjectDay => ({ member_key: "sample-" + index, organization_project_id: project, activity_date: shiftIsoDate(weekStart, offset), seconds: minutes * 60 }))));
  return {
    dataset: { members, groups: [], focusDays: [], projectDays, presence: [] },
    projects: PROJECTS.map((project): TeamProject => ({ id: project.id, organization_id: "sample", name: project[language], description: "", color: project.color, billable: project.billable, status: "active", anchors: [], can_manage: false, created_at: at, updated_at: at })),
    submissions: members.map((member) => ({ member_key: member.member_key, display_name: member.display_name, is_self: false, submitted_at: at })),
    previousSeconds: projectDays.reduce((sum, row) => sum + row.seconds, 0) - 5 * 3600 - 40 * 60,
  };
}
