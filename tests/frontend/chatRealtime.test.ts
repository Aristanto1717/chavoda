import { describe, expect, it } from "vitest";

import { isChatParticipant, mapChatMessages } from "../../frontend/src/lib/chatRealtime";

describe("chat realtime helpers", () => {
  it("accepts only a UID present in the thread participants", () => {
    expect(isChatParticipant(["user-a", "user-b"], "user-a")).toBe(true);
    expect(isChatParticipant(["user-b"], "user-a")).toBe(false);
    expect(isChatParticipant(null, "user-a")).toBe(false);
  });

  it("maps live message snapshots in ascending display order", () => {
    const messages = mapChatMessages([
      {
        id: "new",
        data: () => ({ senderId: "user-b", text: "Halo", createdAt: "2026-01-02" })
      },
      {
        id: "old",
        data: () => ({ senderId: "user-a", text: "Hai", createdAt: "2026-01-01" })
      }
    ]);

    expect(messages).toEqual([
      { id: "old", senderId: "user-a", text: "Hai", createdAt: "2026-01-01" },
      { id: "new", senderId: "user-b", text: "Halo", createdAt: "2026-01-02" }
    ]);
  });
});
