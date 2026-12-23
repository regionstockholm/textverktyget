import { adminRequestHeaders, handleAdminSessionExpiry, requestAdminApi, type AdminTokenProvider } from "./admin_api.js";

export type AdminBackupImportResult = {
  imported: {
    systemPrompts: number;
    tasks: number;
    targetAudiences: number;
    targetAudienceCategories: number;
    ordlista: number;
    ordlistaPreserved: number;
  };
  upgradedFrom?: number;
};

export type AdminBackupClient = {
  requestPayload(): Promise<unknown>;
  postPayload(payload: Record<string, unknown>): Promise<AdminBackupImportResult>;
  importDefault(): Promise<AdminBackupImportResult>;
};

export async function requestAdminBackupPayload(
  token: string,
): Promise<unknown> {
  const response = await fetch("/admin/backup", {
    method: "GET",
    headers: adminRequestHeaders(token),
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!token) handleAdminSessionExpiry(response);

  const payload = (await response.json().catch(() => null)) as
    | { error?: string; message?: string }
    | unknown
    | null;
  if (!response.ok) {
    const errorMessage =
      typeof payload === "object" && payload !== null
        ? (payload as { error?: string; message?: string }).error ||
          (payload as { error?: string; message?: string }).message
        : undefined;
    throw new Error(errorMessage || `Fel (${response.status})`);
  }

  return payload ?? {};
}

export function createAdminBackupClient(
  getToken: AdminTokenProvider,
): AdminBackupClient {
  return {
    requestPayload(): Promise<unknown> {
      return requestAdminBackupPayload(getToken());
    },
    postPayload: payload => requestAdminApi(getToken(), "POST", "/admin/backup", payload),
    importDefault: () => requestAdminApi(getToken(), "POST", "/admin/backup/default"),
  };
}
