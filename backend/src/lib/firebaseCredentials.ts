import type admin from "firebase-admin";

export function parseFirebaseCredentials(rawValue: string): admin.ServiceAccount {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON is empty.");
  }

  let parsed: unknown = null;

  try {
    parsed = JSON.parse(trimmed);
  } catch {
    if (trimmed.startsWith("\"") && trimmed.endsWith("\"")) {
      try {
        parsed = JSON.parse(JSON.parse(trimmed) as string);
      } catch {
        throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON contains invalid JSON.");
      }
    } else {
      throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON contains invalid JSON.");
    }
  }

  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON contains invalid JSON.");
    }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON must contain a service-account JSON object.");
  }

  const credential = parsed as Record<string, unknown>;
  if (
    typeof credential.project_id !== "string"
    || !credential.project_id.trim()
    || typeof credential.client_email !== "string"
    || !credential.client_email.trim()
    || typeof credential.private_key !== "string"
    || !credential.private_key.includes("PRIVATE KEY")
  ) {
    throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON is missing project_id, client_email, or private_key.");
  }

  return credential as unknown as admin.ServiceAccount;
}
