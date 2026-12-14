import { t } from "../../../shared/lib/i18n/index.ts";
import { CodeIcon } from "../../../shared/ui/icons.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import type { ProjectPreset } from "../../settings/ui/settingsForm.ts";

// sessions-live FR-200, FR-201: a project's preset (`settings` BR-29), « Développeur » with a code icon.
export function PresetTag({ preset }: { preset: ProjectPreset }) {
  return (
    <Tag size="sm" icon={preset === "developer" ? <CodeIcon /> : undefined}>
      {t(`projects.settings.preset.${preset}`)}
    </Tag>
  );
}
