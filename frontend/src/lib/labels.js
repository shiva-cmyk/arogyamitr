import i18n from "../i18n";
import { humanize } from "./format";

// Display names for server enum values (statuses, roles, report types…),
// shared by every area. Unknown values fall back to a humanized form so a
// new server value never shows as a raw key. Components calling these must
// themselves use `useTranslation()` so they re-render on a language change.
export const enumLabel = (group, value) =>
    value
        ? i18n.t(`enum.${group}.${value}`, { ns: "common", defaultValue: humanize(value) })
        : "";

export const statusLabel = (status) => enumLabel("status", status);
export const roleLabel = (role) => enumLabel("role", role);
export const genderLabel = (gender) => enumLabel("gender", gender);
export const dayLabel = (day) => enumLabel("day", day);
export const emergencyTypeLabel = (type) => enumLabel("emergencyType", type);
export const reportTypeLabel = (type) => enumLabel("reportType", type);
export const resultFlagLabel = (flag) => enumLabel("resultFlag", flag);
export const severityLabel = (severity) => enumLabel("severity", severity);
export const consentScopeLabel = (scope) => enumLabel("consentScope", scope);
export const caregiverScopeLabel = (scope) => enumLabel("caregiverScope", scope);
export const bloodGroupLabel = (group) => enumLabel("bloodGroup", group);
