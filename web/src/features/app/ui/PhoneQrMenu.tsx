import { useState } from "react";
import { encode } from "uqr";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Dropdown, DropdownNote } from "../../../shared/ui/Dropdown.tsx";
import { QrIcon } from "../../../shared/ui/icons.tsx";
import styles from "./PhoneQrMenu.module.css";

// app FR-30: the QR code of the address a phone opens Selo Ops on, the address under it; without one, how to set it.
export function PhoneQrMenu({ url }: { url: string | null }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <Dropdown
      trigger={<QrIcon />}
      triggerLabel={t("app.phoneQr.label")}
      hasChevron={false}
      align="end"
      isOpen={isOpen}
      onToggle={() => setOpen(!isOpen)}
      onClose={() => setOpen(false)}
      closeLabel={t("app.phoneQr.close")}
      panelLabel={t("app.phoneQr.label")}
    >
      {url === null ? (
        <DropdownNote>{t("app.phoneQr.unset")}</DropdownNote>
      ) : (
        <>
          <DropdownNote>{t("app.phoneQr.scan")}</DropdownNote>
          <QrCode url={url} />
          <p className={styles.url}>{url}</p>
        </>
      )}
    </Dropdown>
  );
}

function QrCode({ url }: { url: string }) {
  // A quiet zone of 4 modules, as the QR standard asks, for the phone's camera to find the code.
  const { size, data } = encode(url, { border: 4 });
  const path = data.flatMap((row, y) => row.flatMap((isDark, x) => (isDark ? [`M${String(x)} ${String(y)}h1v1h-1z`] : []))).join("");
  // Black on white in both themes, not the skin's colours: a camera reads a dark code on a light tile reliably.
  return (
    <svg className={styles.qr} viewBox={`0 0 ${String(size)} ${String(size)}`} role="img" aria-label={t("app.phoneQr.alt", { url })} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}
