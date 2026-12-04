import type { AchievementLayout } from "../types";
import { C15Card } from "./C15Card";
import { C15Share } from "./C15Share";
import { C15Tab } from "./C15Tab";
import "./c15.css";
import "./c15-card.css";

export const c15Layout: AchievementLayout = { Tab: C15Tab, Card: C15Card, Share: C15Share };
