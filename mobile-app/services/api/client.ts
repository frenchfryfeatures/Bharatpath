import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { fetch as expoFetch } from 'expo/fetch';
import { logger } from '@/utils/logger';

/** The problem's stable `code`, the one part of an error body a log keeps. */
function problemCode(data: unknown): string | undefined {
  if (data && typeof data === 'object' && typeof (data as { code?: unknown }).code === 'string') {
    return (data as { code: string }).code;
  }
  return undefined;
}
import { httpErrorMessage, refusalMessage, validationErrorMessage } from './errorMessages';

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  instance?: string;
  request_id?: string;
  params?: Record<string, any>;
}

export class ApiError extends Error {
  problem: ProblemDetails;
  status: number;
  code: string;

  constructor(problem: ProblemDetails) {
    super(problem.title || problem.code || 'API Error');
    this.name = 'ApiError';
    this.problem = problem;
    this.status = problem.status;
    this.code = problem.code;
  }
}

// Stored token holder
let currentAccessToken: string | null = null;

export function setAccessToken(token: string | null) {
  currentAccessToken = token;
}

export function getAccessToken(): string | null {
  return currentAccessToken;
}

// Generate a random UUID string for request correlation (X-Request-ID)
function generateRequestId(): string {
  return 'req_' + Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
}

const IPV4_HOST = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const EXP_DIRECT_HOST = /^([a-z0-9-]+)-\d+\.exp\.direct$/i;
let warnedMissingTunnelApiUrl = false;

export function isIpv4Host(host: string): boolean {
  return IPV4_HOST.test(host);
}

// Get the base API URL based on platform and environment
export function getBaseUrl(): string {
  // 1. If EXPO_PUBLIC_API_BASE_URL is set in .env, honor explicit configuration
  const envUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.trim().replace(/\/+$/, '');
  }

  // 2. On Web: default to localhost directly (browser is on the host Mac)
  if (Platform.OS === 'web') {
    return 'http://localhost:8099/api/v1';
  }

  // 3. If running via Expo Go, inspect Metro hostUri:
  //    - LAN IPv4 (e.g. 192.168.1.34:8081) -> http://192.168.1.34:8099/api/v1
  //    - Expo tunnel (<prefix>-8081.exp.direct) -> companion HTTPS tunnel https://<prefix>-8099.exp.direct/api/v1
  //      (registered on the same ngrok agent by scripts/dev.cjs; never append :8099 to exp.direct)
  const hostUri = Constants.expoConfig?.hostUri || (Constants as any).manifest2?.extra?.expoClient?.hostUri;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      if (isIpv4Host(host)) {
        return `http://${host}:8099/api/v1`;
      }
      const expDirectMatch = EXP_DIRECT_HOST.exec(host);
      if (expDirectMatch) {
        return `https://${expDirectMatch[1]}-8099.exp.direct/api/v1`;
      }
      if (!warnedMissingTunnelApiUrl) {
        warnedMissingTunnelApiUrl = true;
        logger.warn(
          'API',
          `Metro is running via tunnel (${host}), which cannot forward port 8099. Set EXPO_PUBLIC_API_BASE_URL in mobile-app/.env to an HTTPS API tunnel or deployed backend URL.`,
        );
      }
    }
  }

  // 4. Android emulator uses 10.0.2.2 to reach host machine
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:8099/api/v1';
  }

  // 5. Default fallback (iOS simulator or local host)
  return 'http://localhost:8099/api/v1';
}

export type TokenRefreshHandler = (force?: boolean) => Promise<string | null>;

let tokenRefreshHandler: TokenRefreshHandler | null = null;

export function registerTokenRefreshHandler(handler: TokenRefreshHandler | null): void {
  tokenRefreshHandler = handler;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: any;
  headers?: Record<string, string>;
  token?: string;
  skipAuthRefresh?: boolean;
  responseType?: 'arrayBuffer';
  onResponseHeaders?: (headers: Headers) => void;
  timeoutMs?: number;
  expectedProblems?: readonly Pick<ProblemDetails, 'status' | 'code'>[];
  _isRetry?: boolean;
}

/**
 * A file going straight to or from file storage, not through `apiRequest`.
 * When the connection drops, what the phone says ("Unable to resolve host
 * ...") is for the log; the person is told what to do about it.
 */
export async function storageTransfer<T>(
  transfer: () => Promise<T>,
  title = 'Your file could not be sent. Check your connection and try again.',
): Promise<T> {
  try {
    return await transfer();
  } catch (cause) {
    logger.warn('Storage', 'A file transfer did not finish', {
      error: cause instanceof Error ? cause.message : String(cause),
    });
    throw new ApiError({
      type: 'https://bharatpath.example/problems/network_error',
      title,
      status: 0,
      code: 'network_error',
    });
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const baseUrl = getBaseUrl();
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  // Logs name the route, never its query: a search box's text travels there.
  const logEndpoint = cleanEndpoint.split('?')[0];
  const url = `${baseUrl}${cleanEndpoint}`;

  // 1. Proactive freshness check: if using global session token and refresh is enabled,
  // ensure we have a fresh token before making the request.
  let token = options.token || currentAccessToken;
  if (!options.token && !options.skipAuthRefresh && tokenRefreshHandler) {
    try {
      const freshToken = await tokenRefreshHandler(false);
      if (freshToken) {
        token = freshToken;
      }
    } catch (refreshErr) {
      console.warn('[API Client] Proactive token freshness check failed:', refreshErr);
    }
  }

  const requestId = generateRequestId();

  const headers: Record<string, string> = {
    'Accept': 'application/json',
    'X-Request-ID': requestId,
    // No Cache-Control / Pragma / Expires request headers: the server's CORS
    // list does not allow them, so on Expo web every preflight failed with
    // "Disallowed CORS headers" before sign-in reached the API (BP-31).
    // `cache: 'no-store'` below already keeps responses out of the cache.
    ...(Platform.OS !== 'web' && (baseUrl.includes('ngrok') || baseUrl.includes('exp.direct'))
      ? { 'ngrok-skip-browser-warning': '1' }
      : {}),
    ...options.headers,
  };

  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const fetchOptions: RequestInit = {
    method: options.method || 'GET',
    headers,
    cache: 'no-store',
  };

  const controller = new AbortController();
  fetchOptions.signal = controller.signal;
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? (options.body instanceof FormData ? 120_000 : 30_000),
  );

  if (options.body) {
    fetchOptions.body =
      options.body instanceof FormData ? options.body : JSON.stringify(options.body);
  }

  const method = options.method || 'GET';
  const startedAt = Date.now();
  let response: Response;
  try {
    logger.info(
      'API',
      `--> ${method} ${logEndpoint} [${requestId}]`,
      {
        // Metadata only: no body, no query string (it can hold a search a
        // person typed), never the response (BP-03).
        hasAuth: Boolean(token),
        isRetry: Boolean(options._isRetry),
        hasBody: Boolean(options.body),
      },
    );
    response =
      Platform.OS !== 'web' && options.body instanceof FormData
        ? ((await expoFetch(
            url,
            fetchOptions as unknown as Parameters<typeof expoFetch>[1],
          )) as unknown as Response)
        : await fetch(url, fetchOptions);
  } catch (netErr: any) {
    const durationMs = Date.now() - startedAt;
    logger.warn(
      'API',
      `<-- NETWORK FAILURE ${method} ${logEndpoint} [${requestId}] (${durationMs}ms)`,
      { error: netErr?.message || String(netErr), url, timedOut: controller.signal.aborted },
    );
    throw new ApiError({
      type: 'https://bharatpath.example/problems/network_error',
      title: controller.signal.aborted
        ? 'The request timed out. Check your connection and try again.'
        : 'Cannot reach the service. Check your connection and try again.',
      status: 0,
      code: controller.signal.aborted ? 'request_timeout' : 'network_error',
    });
  } finally {
    clearTimeout(timeout);
  }

  // 2. Reactive 401 handling: If server returns 401 Unauthorized (e.g. invalid/expired token),
  // silently refresh via Cognito refresh token and retry the request once.
  if (response.status === 401 && !options._isRetry && !options.skipAuthRefresh && tokenRefreshHandler) {
    logger.warn('API', `401 Unauthorized on ${method} ${logEndpoint} [${requestId}] — attempting token refresh & retry`);
    try {
      const renewedToken = await tokenRefreshHandler(true);
      if (renewedToken) {
        logger.info('API', `Token refreshed successfully. Retrying ${method} ${logEndpoint}`);
        return await apiRequest<T>(endpoint, {
          ...options,
          token: renewedToken,
          _isRetry: true,
        });
      }
    } catch (refreshErr) {
      logger.error('API', `Reactive 401 token refresh failed on ${logEndpoint}`, refreshErr);
    }
  }

  // Check if response is JSON (204/205 carry no body by spec even if a header is set)
  const contentType = response.headers.get('content-type') || '';
  const isNoContent = response.status === 204 || response.status === 205;
  const isJson =
    !isNoContent &&
    (contentType.includes('application/json') || contentType.includes('application/problem+json'));
  let data: any;
  try {
    data = isNoContent
      ? undefined
      : response.ok && options.responseType === 'arrayBuffer'
        ? await response.arrayBuffer()
        : isJson
          ? await response.json()
          : await response.text();
  } catch (parseErr) {
    const durationMs = Date.now() - startedAt;
    logger.error(
      'API',
      `<-- UNREADABLE RESPONSE ${response.status} ${method} ${logEndpoint} [${requestId}] (${durationMs}ms)`,
      parseErr,
      { contentType },
    );
    throw new ApiError({
      type: 'https://bharatpath.example/problems/invalid_response',
      title: 'The service returned an unreadable response. Please try again.',
      status: response.status,
      code: 'invalid_response',
    });
  }

  const durationMs = Date.now() - startedAt;

  if (!response.ok) {
    const ngrokErrorCode =
      response.headers.get('ngrok-error-code') ||
      (!isJson && typeof data === 'string'
        ? (/ERR_NGROK_\d+/i.exec(data)?.[0] ??
          (/Tunnel\s+\S+\s+not found/i.test(data)
            ? 'TUNNEL_NOT_FOUND'
            : response.status === 502 &&
                /ngrok|failed to establish a connection to the local address/i.test(data)
              ? 'TUNNEL_UPSTREAM_OFFLINE'
              : null))
        : null);
    if (ngrokErrorCode) {
      logger.warn(
        'API',
        `<-- TUNNEL GATEWAY ERROR ${response.status} (${ngrokErrorCode}) ${method} ${logEndpoint} [${requestId}] (${durationMs}ms)`,
        {
          status: response.status,
          ngrokErrorCode,
          baseUrl,
        },
      );
      throw new ApiError({
        type: 'https://bharatpath.example/problems/network_error',
        title:
          'Cannot reach the backend through the Expo tunnel. Ensure the local API (:8099) and tunnel are running.',
        status: 0,
        code: 'network_error',
      });
    }

    const isExpectedProblem = isJson && options.expectedProblems?.some(
      ({ status, code }) => status === response.status && code === data?.code
    );
    const isExpectedBusinessState =
      response.status === 402 ||
      (response.status === 404 && cleanEndpoint.includes('/profile/photo'));
    if (isExpectedProblem) {
      logger.info('API', `<-- HTTP ${response.status} ${method} ${logEndpoint} [${requestId}] (${durationMs}ms)`);
    } else if (isExpectedBusinessState) {
      logger.warn(
        'API',
        `<-- HTTP ${response.status} ${method} ${logEndpoint} [${requestId}] (${durationMs}ms)`,
        {
          status: response.status,
          code: problemCode(data),
        },
      );
    } else {
      logger.error(
        'API',
        `<-- HTTP ${response.status} ${method} ${logEndpoint} [${requestId}] (${durationMs}ms)`,
        undefined,
        {
          status: response.status,
          contentType,
          code: problemCode(data),
        },
      );
    }
    if (isJson && data && typeof data === 'object') {
      const detailMsg = Array.isArray(data.detail)
        ? validationErrorMessage(data.detail)
        : typeof data.detail === 'string'
        ? httpErrorMessage(response.status)
        : undefined;

      if (data.code || data.title || detailMsg) {
        throw new ApiError({
          type: data.type || 'https://bharatpath.example/problems/http_error',
          title: detailMsg || refusalMessage(data.code, data.title, response.status, data),
          status: response.status,
          code: data.code || `http_${response.status}`,
          params: data.params || { detail: data.detail },
        });
      }
    }

    throw new ApiError({
      type: 'https://bharatpath.example/problems/http_error',
      title: httpErrorMessage(response.status),
      status: response.status,
      code: `http_${response.status}`,
    });
  }

  if (response.ok && options.onResponseHeaders) {
    options.onResponseHeaders(response.headers);
  }

  logger.info(
    'API',
    `<-- HTTP ${response.status} ${method} ${logEndpoint} [${requestId}] (${durationMs}ms)`,
  );

  return data as T;
}
