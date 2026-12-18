export class AdapterDisabledError extends Error {
  constructor(service: string) {
    super(`${service} adapter is disabled`);
    this.name = "AdapterDisabledError";
  }
}

export class AdapterConfigurationError extends Error {
  constructor() {
    super("Pi adapter configuration is incomplete");
    this.name = "AdapterConfigurationError";
  }
}

export interface PiAdapter {
  getBalance(uid: string): Promise<{ amount: string }>;
  createPayment(input: { uid: string; amount: string; memo: string; idempotencyKey: string }): Promise<{ paymentId: string; status: string; stub: false }>;
  verifyPayment(paymentId: string): Promise<{ status: string; amount: string; stub: false }>;
}

function piConfig(): { baseUrl: string; apiKey: string; privateSeed: string | undefined } {
  const baseUrl = process.env.PI_API_BASE_URL?.trim().replace(/\/$/, "");
  const apiKey = process.env.PI_API_KEY?.trim();
  const privateSeed = process.env.PI_WALLET_PRIVATE_SEED?.trim();
  if (!baseUrl || !apiKey) throw new AdapterConfigurationError();
  return { baseUrl, apiKey, privateSeed };
}

async function piFetch(path: string, init: RequestInit): Promise<{ status: string; amount: string; paymentId?: string }> {
  const { baseUrl, apiKey } = piConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {})
      }
    });
    if (!response.ok) throw new Error("Pi API request failed");
    const body = await response.json() as Record<string, unknown>;
    return {
      status: typeof body.status === "string" ? body.status : "unknown",
      amount: typeof body.amount === "string" ? body.amount : typeof body.amount === "number" ? String(body.amount) : "0",
      paymentId: typeof body.paymentId === "string" ? body.paymentId : typeof body.identifier === "string" ? body.identifier : undefined
    };
  } catch {
    throw new Error("Pi adapter request unavailable");
  } finally {
    clearTimeout(timeout);
  }
}

export function createPiAdapter(enabled: boolean): PiAdapter {
  return {
    async getBalance(uid: string): Promise<{ amount: string }> {
      if (!enabled) throw new AdapterDisabledError("Pi");
      const result = await piFetch(`/v2/users/${encodeURIComponent(uid)}/balance`, { method: "GET" });
      return { amount: result.amount };
    },
    async createPayment(input): Promise<{ paymentId: string; status: string; stub: false }> {
      if (!enabled) throw new AdapterDisabledError("Pi");
      const result = await piFetch("/v2/payments", {
        method: "POST",
        body: JSON.stringify({ uid: input.uid, amount: input.amount, memo: input.memo, idempotencyKey: input.idempotencyKey }),
        headers: { "Idempotency-Key": input.idempotencyKey }
      });
      if (!result.paymentId) throw new Error("Pi payment response is invalid");
      return { paymentId: result.paymentId, status: result.status, stub: false };
    },
    async verifyPayment(paymentId: string): Promise<{ status: string; amount: string; stub: false }> {
      if (!enabled) throw new AdapterDisabledError("Pi");
      const result = await piFetch(`/v2/payments/${encodeURIComponent(paymentId)}`, { method: "GET" });
      return { status: result.status, amount: result.amount, stub: false };
    }
  };
}
