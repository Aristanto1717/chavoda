import { beforeEach, describe, expect, it, vi } from "vitest";

import { getAppCheckHeaders } from "../../frontend/src/lib/appCheck";

describe("frontend App Check headers", () => {
  const getTokenMock = vi.fn();

  beforeEach(() => {
    getTokenMock.mockReset();
  });

  it("adds X-Firebase-AppCheck when App Check returns a token", async () => {
    getTokenMock.mockResolvedValue({ token: "app-check-token" });
    const appCheck = {} as never;

    const headers = await getAppCheckHeaders(
      appCheck,
      "https://api.example.com",
      "https://api.example.com/api/gift/send",
      getTokenMock
    );

    expect(getTokenMock).toHaveBeenCalledWith(appCheck, false);
    expect(headers).toEqual({ "X-Firebase-AppCheck": "app-check-token" });
  });

  it("does not send the token to a different domain", async () => {
    getTokenMock.mockResolvedValue({ token: "app-check-token" });

    const headers = await getAppCheckHeaders(
      {} as never,
      "https://api.example.com",
      "https://other.example.com/api/gift/send",
      getTokenMock
    );

    expect(getTokenMock).not.toHaveBeenCalled();
    expect(headers).toEqual({});
  });

  it("continues without a header when token retrieval fails", async () => {
    getTokenMock.mockRejectedValue(new Error("App Check unavailable"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const headers = await getAppCheckHeaders(
      {} as never,
      "https://api.example.com",
      "https://api.example.com/api/wallet/me",
      getTokenMock
    );

    expect(headers).toEqual({});
  });
});
