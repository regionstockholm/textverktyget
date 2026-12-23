import type { AdminBackupClient } from "../admin_backup.js";
import type { AdminFeedback } from "../admin_feedback.js";

type BackupPanelRefs = {
  backupDownloadButton: HTMLButtonElement;
  backupUploadInput: HTMLInputElement;
  backupImportButton: HTMLButtonElement;
  backupDefaultButton: HTMLButtonElement;
};

type BackupPanelOptions = {
  refs: BackupPanelRefs;
  backupClient: AdminBackupClient;
  feedback: AdminFeedback;
  onImported(): Promise<boolean>;
};

function formatBackupFilename(): string {
  const date = new Date();
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}-textverktyg.json`;
}

async function readBackupFile(input: HTMLInputElement): Promise<Record<string, unknown>> {
  const file = input.files?.[0];
  if (!file) {
    throw new Error("Välj en JSON-fil.");
  }

  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error("Kunde inte läsa JSON-filen.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Backup-filen saknar korrekt struktur.");
  }

  const record = parsed as Record<string, unknown>;
  if (
    record.schemaVersion === undefined ||
    record.app === undefined ||
    record.settings === undefined
  ) {
    throw new Error("Backup-filen saknar obligatoriska fält.");
  }

  return record;
}

export function initBackupPanel({
  refs,
  backupClient,
  feedback,
  onImported,
}: BackupPanelOptions): void {
  const { setStatus, showHint, showButtonHint } = feedback;

  const downloadBackup = async (): Promise<void> => {
    try {
      setStatus("Hämtar backup...");
      const payload = await backupClient.requestPayload();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = formatBackupFilename();
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setStatus("Backup hämtad.");
      showButtonHint(refs.backupDownloadButton, "Hämtad.", "success");
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : "Kunde inte hämta backup.",
      );
      showButtonHint(refs.backupDownloadButton, "Fel.", "error");
    }
  };

  const importBackup = async (source: "default" | "file"): Promise<void> => {
    const useDefault = source === "default";
    const button = useDefault ? refs.backupDefaultButton : refs.backupImportButton;
    if (button.disabled) return;
    refs.backupDefaultButton.disabled = refs.backupImportButton.disabled = true;
    try {
      const file = useDefault ? null : await readBackupFile(refs.backupUploadInput);
      const name = useDefault ? "standardkonfigurationen" : "den valda backupfilen";
      if (!window.confirm(
        `Vill du läsa in ${name}?\n\n` +
        "Detta ersätter AI- och driftinställningar, promptar, uppgifter och målgrupper. " +
        "Din ordlista ersätts bara om filen innehåller ord.\n\nKonton, loggar och API-nycklar påverkas inte.",
      )) return;
      setStatus("Importerar konfiguration...");
      const result = file ? await backupClient.postPayload(file) : await backupClient.importDefault();
      refs.backupUploadInput.value = "";
      if (!await onImported().catch(() => false)) {
        setStatus("Importen är klar, men adminpanelen kunde inte uppdateras helt. Ladda om sidan.");
        showButtonHint(button, "Ladda om sidan.", "error");
        return;
      }
      const counts = result.imported;
      const ordlista = counts.ordlistaPreserved > 0
        ? `Befintlig ordlista bevarades (${counts.ordlistaPreserved} ord).`
        : `Importerade ordlisteposter: ${counts.ordlista}.`;
      const title = useDefault ? "Standardkonfigurationen har lästs in." : "Backup importerad.";
      const upgrade = result.upgradedFrom === 4
        ? " Äldre säkerhetskopia uppgraderad. Tänkande har aktiverats för importerade uppgifter och kan ändras under Uppgifter."
        : "";
      setStatus(
        `${title} Systempromptar: ${counts.systemPrompts}, uppgifter: ${counts.tasks}, ` +
        `målgrupper: ${counts.targetAudiences}, kategorier: ${counts.targetAudienceCategories}. ` +
        `${ordlista}${upgrade}`,
      );
      showHint("Import klar.", "success");
      showButtonHint(button, "Import klar.", "success");
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : "Kunde inte importera backup.",
      );
      showButtonHint(button, "Fel.", "error");
    } finally {
      refs.backupDefaultButton.disabled = refs.backupImportButton.disabled = false;
    }
  };

  refs.backupDownloadButton.addEventListener("click", () => {
    downloadBackup();
  });

  refs.backupImportButton.addEventListener("click", () => importBackup("file"));
  refs.backupDefaultButton.addEventListener("click", () => importBackup("default"));
}
