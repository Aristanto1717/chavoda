import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { AdapterDisabledError } from "./piAdapter.js";

export interface LiveKitResult {
  roomId: string;
  roomName: string;
  stub?: boolean;
}

export interface LiveKitTokenResult {
  token: string;
  url: string;
  stub?: boolean;
}

export interface LiveKitAdapter {
  createRoom(input: { roomName: string; metadata?: Record<string, unknown> }): Promise<LiveKitResult>;
  createToken(input: { roomName: string; identity: string; ttlSeconds: number }): Promise<LiveKitTokenResult>;
  hasParticipant(input: { roomName: string; identity: string }): Promise<boolean>;
  endRoom(roomName: string): Promise<void>;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs = 10_000): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error("LiveKit request timed out")), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timeout) clearTimeout(timeout);
  });
}

function liveKitConfig(): { apiKey: string; apiSecret: string; url: string } {
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  const url = process.env.LIVEKIT_URL?.trim();
  if (!apiKey || !apiSecret || !url) throw new Error("LiveKit adapter configuration is incomplete");
  return { apiKey, apiSecret, url };
}

export function liveKitParticipantPresent(
  participants: Array<{ identity?: unknown }>,
  identity: string
): boolean {
  return participants.some((participant) =>
    typeof participant.identity === "string" && participant.identity === identity
  );
}

export function createLiveKitAdapter(enabled: boolean): LiveKitAdapter {
  return {
    async createRoom(input): Promise<LiveKitResult> {
      if (!enabled) return { roomId: `stub-${input.roomName}`, roomName: input.roomName, stub: true };
      const config = liveKitConfig();
      const client = new RoomServiceClient(config.url, config.apiKey, config.apiSecret);
      const room = await withTimeout(client.createRoom({ name: input.roomName, metadata: JSON.stringify(input.metadata ?? {}) }));
      return { roomId: room.sid ?? `stub-${input.roomName}`, roomName: room.name ?? input.roomName };
    },
    async createToken(input): Promise<LiveKitTokenResult> {
      if (!enabled) {
        return { token: `stub-token-${input.identity}-${input.ttlSeconds}`, url: "stub://livekit", stub: true };
      }
      const config = liveKitConfig();
      const token = new AccessToken(config.apiKey, config.apiSecret, { identity: input.identity, ttl: input.ttlSeconds });
      token.addGrant({ roomJoin: true, room: input.roomName });
      const jwt = await withTimeout(token.toJwt());
      return { token: jwt, url: config.url, stub: false };
    },
    async hasParticipant(input): Promise<boolean> {
      if (!enabled) return false;
      const config = liveKitConfig();
      const client = new RoomServiceClient(config.url, config.apiKey, config.apiSecret);
      const participants = await withTimeout(client.listParticipants(input.roomName));
      return liveKitParticipantPresent(
        participants.map((participant) => ({ identity: participant.identity })),
        input.identity
      );
    },
    async endRoom(roomName: string): Promise<void> {
      if (!enabled) throw new AdapterDisabledError("LiveKit");
      const config = liveKitConfig();
      const client = new RoomServiceClient(config.url, config.apiKey, config.apiSecret);
      await withTimeout(client.deleteRoom(roomName));
    }
  };
}
