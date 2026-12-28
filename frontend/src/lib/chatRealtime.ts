import type { ChatMessage } from "@/lib/api";

export interface ChatRealtimeDocument {
  id: string;
  data(): Record<string, unknown>;
}

export function isChatParticipant(participants: unknown, uid: string | undefined): boolean {
  return Boolean(uid) && Array.isArray(participants) && participants.includes(uid);
}

export function mapChatMessages(documents: ChatRealtimeDocument[]): ChatMessage[] {
  return documents
    .map((document) => {
      const data = document.data();
      return {
        id: document.id,
        senderId: typeof data.senderId === "string" ? data.senderId : "",
        text: typeof data.text === "string" ? data.text : "",
        createdAt: data.createdAt
      };
    })
    .reverse();
}
