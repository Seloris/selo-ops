import { useState, type FormEvent } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import type { SeenService } from "../data/useServers.ts";
import styles from "./ServerSettingsPanel.module.css";

type Kind = "port" | "windowsService" | "processName";
const NAME = /^[\w .-]{1,100}$/;

// `servers` FR-12, `server` BR-09: a service « vu seulement »: a name with a port, a Windows service name or a process name.
export function SeenServiceForm({ isPending, onAdd }: { isPending: boolean; onAdd(service: SeenService): void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("port");
  const [value, setValue] = useState("");
  const [errors, setErrors] = useState<{ name: string | null; value: string | null }>({ name: null, value: null });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    const port = Number(trimmed);
    const isValueValid = kind === "port" ? Number.isInteger(port) && port >= 1 && port <= 65535 : NAME.test(trimmed);
    const next = { name: name.trim() === "" ? t("servers.settings.nameRequired") : null, value: isValueValid ? null : t(kind === "port" ? "servers.settings.portInvalid" : "servers.settings.nameInvalid") };
    setErrors(next);
    if (next.name !== null || next.value !== null) return;
    onAdd({ name: name.trim(), ...(kind === "port" ? { port } : { [kind]: trimmed }) });
    setName("");
    setValue("");
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <Field label={t("servers.settings.seenName")} error={errors.name}>
        {(control) => <TextInput {...control} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label={t("servers.settings.seenKind")} error={null}>
        {(control) => (
          <Select {...control} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="port">{t("servers.settings.kindPort")}</option>
            <option value="windowsService">{t("servers.settings.kindWindowsService")}</option>
            <option value="processName">{t("servers.settings.kindProcess")}</option>
          </Select>
        )}
      </Field>
      <Field label={t(kind === "port" ? "servers.settings.kindPort" : kind === "windowsService" ? "servers.settings.kindWindowsService" : "servers.settings.kindProcess")} error={errors.value}>
        {(control) => <TextInput {...control} value={value} inputMode={kind === "port" ? "numeric" : undefined} maxLength={100} onChange={(e) => setValue(e.target.value)} />}
      </Field>
      <Button type="submit" size="sm" disabled={isPending}>
        {t("servers.settings.add")}
      </Button>
    </form>
  );
}
