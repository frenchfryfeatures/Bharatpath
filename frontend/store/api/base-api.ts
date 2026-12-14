import {
  createApi,
  fetchBaseQuery,
} from "@reduxjs/toolkit/query/react";

import { getStoredToken } from "@/lib/auth/token";
import { handleSessionExpired } from "@/lib/auth/handle-session-expired";
import { getFreshToken, refreshSession } from "@/lib/auth/refresh-session";
import { stepUpKind } from "@/lib/auth/step-up";
import { stepUp } from "@/lib/auth/step-up-host";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ??
  "https://bharatpath-api.duckdns.org/api/v1";

function serializeParams(params: Record<string, unknown>) {
  const searchParams = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) {
      continue;
    }

    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      searchParams.append(key, String(item));
    }
  }

  return searchParams.toString();
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: API_URL,

  paramsSerializer: serializeParams,

  credentials: "include",

  prepareHeaders: async (headers) => {
    headers.set(
      "Accept",
      "application/json",
    );

    /*
     * The signed-in user's token, minted at login and kept in local
     * storage, authenticates every direct backend call. Falls back to the
     * local-dev NEXT_PUBLIC_API_BEARER_TOKEN when no one is signed in.
     */
    const bearerToken =
      (await getFreshToken()) ?? process.env.NEXT_PUBLIC_API_BEARER_TOKEN;

    if (bearerToken) {
      headers.set(
        "Authorization",
        `Bearer ${bearerToken}`,
      );
    }

    return headers;
  },
});

export const baseApi = createApi({
  refetchOnFocus: true,
  refetchOnReconnect: true,
  refetchOnMountOrArgChange: 30,

  reducerPath: "api",

  baseQuery: async (args, api, extraOptions) => {
    const request = typeof args === "string" ? { url: args } : args;

    const send = async (extra: Record<string, string>) => {
      const headers = new Headers(request.headers as HeadersInit | undefined);
      for (const [name, value] of Object.entries(extra)) headers.set(name, value);
      const attempt = { ...request, headers };

      const hadSession = Boolean(getStoredToken());
      let result = await rawBaseQuery(attempt, api, extraOptions);
      // "Confirm it's you" is also a 401, and the session behind it is fine.
      if (hadSession && result.error?.status === 401 && !stepUpKind(result.error)) {
        // The access token lives under an hour; the refresh token behind it
        // lasts 30 days. Only a refused refresh ends the session.
        const renewed = await refreshSession(true);
        if (renewed.status === "OK") {
          result = await rawBaseQuery(attempt, api, extraOptions);
        }
        if (
          renewed.status === "EXPIRED" ||
          (renewed.status === "OK" && result.error?.status === 401 && !stepUpKind(result.error))
        ) {
          handleSessionExpired();
        }
      }
      return result;
    };

    // Console routes may ask for a reason, a recent sign-in or an authenticator.
    const who = (api.getState() as { auth?: { user?: { id?: string } | null } }).auth?.user?.id ?? "";
    return stepUp.run(send, { method: request.method ?? "GET", path: request.url, who });
  },

  tagTypes: [
    "Auth",
    "Admin",
    "College",
    "Student",
    "Analytics",
    "Billing",
    "Job",
    "Candidate",
    "Application",
    "Team",
    "Kyb",
    "Image",
    "Support",
  ],

  endpoints: () => ({}),
});
