export declare const ENV_FILE_VAR: string;
export declare const URL_VAR: string;

export type TestKeys = {
  CLERK_PUBLISHABLE_KEY: string;
  CLERK_SECRET_KEY: string;
  STRIPE_SECRET_KEY: string;
};

export type TestEnv =
  | { ready: false; reason: string }
  | { ready: true; keys: TestKeys; origin: string };

export declare function loadTestEnv(env?: Record<string, string | undefined>): TestEnv;
export declare function frontendApiHost(publishableKey: string): string;
export declare function redact(text: unknown): string;

/** Parsed API response; callers read only the fields they need. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ApiObject = any;
export declare function createStripeClient(secretKey: string): (method: string, path: string, params?: object) => Promise<ApiObject>;
export declare function createClerkClient(secretKey: string): (method: string, path: string, body?: object) => Promise<ApiObject>;
