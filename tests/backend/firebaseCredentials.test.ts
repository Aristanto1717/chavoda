import { describe, expect, it } from "vitest";
import { parseFirebaseCredentials } from "../../backend/src/lib/firebaseCredentials.js";

const credential = {
  project_id: "pitalk-9eb51",
  client_email: "firebase-adminsdk@example.iam.gserviceaccount.com",
  private_key: "-----BEGIN PRIVATE KEY-----\\nkey-data\\n-----END PRIVATE KEY-----\\n"
};

describe("Firebase credential JSON parsing", () => {
  it("accepts a raw service-account JSON object", () => {
    const parsed = parseFirebaseCredentials(JSON.stringify(credential));
    expect(parsed.project_id).toBe("pitalk-9eb51");
  });

  it("accepts a JSON-string-wrapped service-account object", () => {
    const wrapped = JSON.stringify(JSON.stringify(credential));
    const parsed = parseFirebaseCredentials(wrapped);
    expect(parsed.client_email).toBe(credential.client_email);
  });

  it("rejects an incomplete credential object", () => {
    expect(() => parseFirebaseCredentials(JSON.stringify({ project_id: "pitalk" })))
      .toThrow(/missing project_id, client_email, or private_key/i);
  });

  it("rejects invalid JSON without exposing its contents", () => {
    expect(() => parseFirebaseCredentials("{secret-value"))
      .toThrow("GOOGLE_APPLICATION_CREDENTIALS_JSON contains invalid JSON.");
  });
});
