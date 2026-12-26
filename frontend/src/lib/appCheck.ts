import { getToken, type AppCheck } from "firebase/app-check";

export type AppCheckHeaders = Record<string, string>;
export type AppCheckTokenGetter = (
  appCheck: AppCheck,
  forceRefresh: boolean
) => Promise<{ token: string }>;

function isBackendRequest(baseUrl: string, requestUrl: string): boolean {
  try {
    return new URL(requestUrl).origin === new URL(baseUrl).origin;
  } catch {
    return false;
  }
}

export async function getAppCheckHeaders(
  appCheck: AppCheck | null,
  baseUrl: string,
  requestUrl: string,
  tokenGetter: AppCheckTokenGetter = getToken
): Promise<AppCheckHeaders> {
  if (!isBackendRequest(baseUrl, requestUrl)) {
    return {};
  }

  if (!appCheck) {
    console.warn("[app-check] App Check is not initialized; continuing without verification token.");
    return {};
  }

  try {
    const result = await tokenGetter(appCheck, false);
    if (!result.token) {
      console.warn("[app-check] No App Check token was returned; continuing without header.");
      return {};
    }
    return { "X-Firebase-AppCheck": result.token };
  } catch (error) {
    console.warn("[app-check] Unable to obtain App Check token; continuing without header.", error);
    return {};
  }
}
