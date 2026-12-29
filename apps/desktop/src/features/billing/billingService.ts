/** Billing wire IDs; individual is presented as Drifty Pro. */
export type BillingPlanId = "free" | "individual";

import { invoke, isTauri } from "@tauri-apps/api/core";
import { supabase } from "../../lib/supabase/client";
import { CHECKOUT_FAILURE_CODES } from "../../lib/analytics/eventTaxonomy";
import { withCloudDevicePayload } from "../cloud-devices/cloudDeviceIdentity";
import { resolveInitialDisplayLanguage } from "../localization/languagePreference";
import type { CloudDeviceAccess, CloudDeviceRecord } from "../cloud-devices/cloudDeviceService";
import {
  INDIVIDUAL_PRICING,
  STANDARD_PRICING_CURRENCIES,
  readIndividualPricingQuote,
  resolveIndividualPricingDeviceContext,
  type IndividualPricingDeviceContext,
  type IndividualPricingQuote,
} from "./individualPricing";
import { invokeEdgeFunction } from "../../lib/supabase/edgeFunction";

export type BillingEntitlementOrganizationRole = "owner" | "admin" | "member";
export type BillingEntitlementOrganization = {
  id: string;
  name: string;
  role: BillingEntitlementOrganizationRole;
  seatId: string;
};

export type CloudTrialActivation = {
  readonly state: "available" | "started" | "unavailable";
  readonly startedAt: string | null;
  readonly endsAt: string | null;
};

export type BillingEntitlement = {
  trialActivation?: CloudTrialActivation;
  plan: "individual";
  status: "trialing" | "active" | "locked";
  canUseApp: boolean;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  accessSource?: "standard_trial" | "promotion" | "subscription";
  entitlementOwner?: "individual" | "organization";
  organization?: BillingEntitlementOrganization;
  lockedReason?: "trial_expired" | "payment_required" | "billing_missing" | "device_limit_reached";
  deviceAccess?: CloudDeviceAccess;
  cloudDevices?: readonly CloudDeviceRecord[];
  /** A first-year price the server issued to this account; see `requestFirstYearOffer`. */
  firstYearOffer?: FirstYearOffer;
};

/**
 * A one-time first-year price on the yearly plan, issued by the server to some
 * accounts after their trial. The app shows it and sends its id at checkout;
 * the server decides who gets it and applies the discount.
 */
export type FirstYearOffer = {
  readonly id: string;
  readonly kind: "first_year_yearly";
  readonly billingInterval: "yearly";
  readonly currency: "USD";
  readonly regularAmountMinor: number;
  readonly amountMinor: number;
  readonly monthlyAmountMinor: number;
  readonly expiresAt: string;
};

export type BillingResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

export type CheckoutFailureCode = Exclude<(typeof CHECKOUT_FAILURE_CODES)[number], "uncoded">;

export type CheckoutResult<T> =
  | { success: true; data: T }
  | { success: false; error: string; code?: CheckoutFailureCode };

export type CouponRedemption = {
  readonly status: "redeemed" | "already_redeemed";
  readonly grantedDays: number;
  readonly trialEndsAt: string;
  readonly redeemedAt: string;
};

export type CouponRedemptionFailureCode =
  | "coupon_invalid"
  | "coupon_inactive"
  | "coupon_not_started"
  | "coupon_expired"
  | "coupon_exhausted"
  | "coupon_rate_limited"
  | "coupon_already_subscribed"
  | "coupon_own_invite"
  | "coupon_invite_new_accounts_only"
  | "full_account_required"
  | "sign_in_required"
  | "coupon_unavailable";

export type CouponRedemptionResult =
  | { readonly success: true; readonly data: CouponRedemption }
  | { readonly success: false; readonly code: CouponRedemptionFailureCode; readonly error: string };

export type FriendInviteStatus = "uncreated" | "active" | "exhausted" | "expired" | "inactive";

export type FriendInviteClaim = {
  readonly claimedAt: string;
};

export type FriendInvite = {
  readonly code: string | null;
  /** End of this account's own 14-day window for entering a friend's code; null hides code entry. */
  readonly codeEntryUntil: string | null;
  readonly durationDays: number;
  readonly claimedCount: number;
  readonly maxClaims: number;
  readonly expiresAt: string | null;
  readonly status: FriendInviteStatus;
  /** Newest first. Only when a friend claimed the gift, never who. */
  readonly claims: readonly FriendInviteClaim[];
};

/** `disabled` means the owner has not opened friend invites; the row stays hidden. */
export type FriendInviteResult =
  | { readonly kind: "ready"; readonly invite: FriendInvite }
  | { readonly kind: "disabled" }
  | { readonly kind: "unavailable" };

export type BillingInterval = "monthly" | "quarterly" | "yearly";

type BillingEntitlementResponse = {
  entitlement?: BillingEntitlement;
  deviceAccess?: unknown;
  cloudDevices?: unknown;
  offer?: unknown;
  error?: string;
};

type CheckoutResponse = {
  url?: string;
  quote?: unknown;
  code?: unknown;
  error?: string;
};

type BillingPortalResponse = {
  url?: string;
  customer_portal_url?: string;
  customerPortalUrl?: string;
  error?: string;
};

type CouponRedemptionResponse = {
  readonly redemption?: unknown;
  readonly code?: unknown;
  readonly error?: unknown;
};

type BillingFunctionInvokeOptions = {
  readonly body?: unknown;
  readonly signal?: AbortSignal;
  readonly timeout?: number;
};

type BillingFunctionInvoker = {
  invoke<T>(functionName: string, options?: BillingFunctionInvokeOptions): Promise<{ data: T | null; error: unknown }>;
};

type BillingClient = {
  readonly functions: BillingFunctionInvoker;
} | null;

const GENERIC_BILLING_ERROR = "Unable to check billing status.";
// The Edge path has independent 8-second auth and RPC budgets. Keep the
// desktop budget above their combined ceiling so a successful database commit
// is not routinely reported as a client timeout.
export const COUPON_REDEMPTION_TIMEOUT_MS = 20_000;
export const BILLING_ENTITLEMENT_TIMEOUT_MS = 20_000;
export const FRIEND_INVITE_TIMEOUT_MS = 20_000;

async function invokeEntitlementRead(
  client: NonNullable<BillingClient>,
  functionName: string,
  body: unknown,
  signal: AbortSignal,
): Promise<{ data: BillingEntitlementResponse | null; error: unknown }> {
  const isRead = functionName === "get-cloud-trial-entitlement" || functionName === "get-billing-entitlement";
  if (!supabase || client !== supabase || !isTauri() || !isRead) {
    return client.functions.invoke<BillingEntitlementResponse>(functionName, {
      body, signal, timeout: BILLING_ENTITLEMENT_TIMEOUT_MS,
    });
  }

  // An absent function's gateway response omits content-type from its CORS
  // allowlist. WebViews therefore hide the 404 behind a fetch error, preventing
  // the explicitly supported legacy-server fallback. Native HTTP preserves the
  // actual status; only a confirmed 404 may invoke the auto-granting getter.
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sign in to check billing status.");
  signal.throwIfAborted();
  const response = await invoke<{ status: number; body: string }>("cloud_sync_http_post", {
    request: {
      url: `${String(import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "")}/functions/v1/${functionName}`,
      bearerToken: accessToken,
      apikey: String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? ""),
      bodyJson: body,
      timeoutMs: BILLING_ENTITLEMENT_TIMEOUT_MS,
    },
  });
  signal.throwIfAborted();
  if (response.status >= 400) {
    return { data: null, error: { context: new Response(response.body, { status: response.status }) } };
  }
  try {
    return { data: JSON.parse(response.body) as BillingEntitlementResponse, error: null };
  } catch {
    throw new Error("Billing entitlement returned an invalid response.");
  }
}

async function invokeEntitlement(
  client: NonNullable<BillingClient>,
  functionName: string,
  body: unknown,
): Promise<{ data: BillingEntitlementResponse | null; error: unknown }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Cloud entitlement timed out. Try again."));
    }, BILLING_ENTITLEMENT_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      invokeEntitlementRead(client, functionName, body, controller.signal),
      timeout,
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function fetchBillingEntitlement(
  client: BillingClient = supabase,
  options: {
    /**
     * Ask for the first-year offer. Only a client that would show it asks, so
     * the server never spends an account's one offer on a hidden surface. The
     * device's region lets the server leave regional-pilot devices out.
     */
    readonly requestFirstYearOffer?: boolean;
  } = {},
): Promise<BillingResult<BillingEntitlement>> {
  if (!client) return { success: false, error: "Billing is unavailable because Supabase is not configured." };

  try {
    // The server writes the one-time welcome email in this language.
    const body = await withCloudDevicePayload({
      emailLocale: resolveInitialDisplayLanguage() === "ko" ? "ko" : "en",
      ...(options.requestFirstYearOffer
        ? { offers: ["first_year_yearly"], ...resolveIndividualPricingDeviceContext() }
        : {}),
    });
    let { data, error } = await invokeEntitlement(client, "get-cloud-trial-entitlement", body);
    // Only an absent endpoint is permission to use the legacy getter, which can
    // grant a trial. A timeout or service failure must never silently start one.
    if (isMissingBillingEndpoint(error)) {
      ({ data, error } = await invokeEntitlement(client, "get-billing-entitlement", body));
    }

    if (error) return { success: false, error: await readFunctionError(error, GENERIC_BILLING_ERROR) };
    if (data?.error) return { success: false, error: data.error };
    const entitlement = enrichBillingEntitlement(data);
    if (!isBillingEntitlement(entitlement)) return { success: false, error: "Billing entitlement returned an invalid response." };

    return { success: true, data: entitlement };
  } catch (error) {
    return { success: false, error: error instanceof Error && error.message ? error.message : GENERIC_BILLING_ERROR };
  }
}

export { canStartCloudTrial } from "./billingEligibility";

export async function startCloudTrial(client: BillingClient = supabase, expectedAccountId?: string): Promise<BillingResult<BillingEntitlement>> {
  if (!client) return { success: false, error: "Billing is unavailable because Supabase is not configured." };
  try {
    const body = await withCloudDevicePayload({ activation: "explicit-v1", ...(expectedAccountId ? { expectedAccountId } : {}) });
    const { data, error } = await invokeEntitlement(client, "start-cloud-trial", body);
    if (error) return { success: false, error: await readFunctionError(error, "Unable to start the trial. Try again.") };
    if (data?.error) return { success: false, error: data.error };
    if (!isCloudDeviceAccess(data?.deviceAccess) || !data.deviceAccess.allowed || !data.deviceAccess.deviceId?.trim()) {
      return { success: false, error: "Trial activation did not confirm access for this device. Try again." };
    }
    const entitlement = enrichBillingEntitlement(data);
    if (!isBillingEntitlement(entitlement) || !entitlement.trialActivation || entitlement.trialActivation.state === "available") {
      return { success: false, error: "Trial activation returned an invalid response." };
    }
    return { success: true, data: entitlement };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Unable to start the trial. Try again." };
  }
}

function isMissingBillingEndpoint(error: unknown): boolean {
  return isRecord(error) && isRecord(error.context) && error.context.status === 404;
}

export async function createIndividualCheckout(
  billingInterval: BillingInterval,
  pricingQuoteOrClient: IndividualPricingQuote | BillingClient = null,
  client: BillingClient = supabase,
  options: { readonly offerId?: string | null } = {},
): Promise<CheckoutResult<{ url: string }>> {
  // Preserve the existing `(interval, client)` test/integration seam while the
  // app uses `(interval, quote)` for the regional assignment.
  const pricingQuote = isBillingClient(pricingQuoteOrClient) ? null : pricingQuoteOrClient;
  const resolvedClient = isBillingClient(pricingQuoteOrClient) ? pricingQuoteOrClient : client;
  if (!resolvedClient) return { success: false, error: "Billing is unavailable because Supabase is not configured." };

  try {
    const { data, error } = await invokeEdgeFunction<CheckoutResponse>(resolvedClient, "create-polar-checkout", {
      timeout: 30_000,
      body: {
        plan: "individual",
        billingInterval,
        pricingRevision: INDIVIDUAL_PRICING.revision,
        trialActivation: "explicit-v1",
        ...(pricingQuote?.assignmentId ? { pricingAssignmentId: pricingQuote.assignmentId } : {}),
        // The server charges this currency or refuses; omitting it means USD.
        ...(pricingQuote?.variant === "standard" && pricingQuote.currency !== "USD"
          ? { currency: pricingQuote.currency }
          : {}),
        ...(options.offerId ? { offerId: options.offerId } : {}),
      },
    });

    if (error) {
      const body = await readFunctionErrorBody(error);
      const code = readCheckoutFailureCode(isRecord(body) ? body.code : undefined);
      return {
        success: false,
        error: readErrorMessage(body) ?? "Unable to create checkout.",
        ...(code ? { code } : {}),
      };
    }
    if (data?.error) {
      const code = readCheckoutFailureCode(data.code);
      return { success: false, error: data.error, ...(code ? { code } : {}) };
    }
    if (!data?.url) return { success: false, error: "Checkout did not return a redirect URL." };

    return { success: true, data: { url: data.url } };
  } catch (error) {
    return { success: false, error: error instanceof Error && error.message ? error.message : "Unable to create checkout." };
  }
}

export async function fetchIndividualPricingQuote(
  deviceContext: IndividualPricingDeviceContext = resolveIndividualPricingDeviceContext(),
  client: BillingClient = supabase,
): Promise<BillingResult<IndividualPricingQuote>> {
  if (!client) return { success: false, error: "Billing is unavailable because Supabase is not configured." };

  try {
    const { data, error } = await invokeEdgeFunction<CheckoutResponse>(client, "create-polar-checkout", {
      timeout: 30_000,
      body: {
        action: "quote",
        plan: "individual",
        billingInterval: "monthly",
        pricingRevision: INDIVIDUAL_PRICING.revision,
        trialActivation: "explicit-v1",
        deviceRegion: deviceContext.deviceRegion,
        deviceTimeZone: deviceContext.deviceTimeZone,
        supportedCurrencies: STANDARD_PRICING_CURRENCIES,
      },
    });
    if (error) return { success: false, error: await readFunctionError(error, "Unable to confirm current pricing.") };
    if (data?.error) return { success: false, error: data.error };
    const quote = readIndividualPricingQuote(data?.quote);
    if (!quote) return { success: false, error: "Pricing returned an invalid response." };
    return { success: true, data: quote };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error && error.message ? error.message : "Unable to confirm current pricing.",
    };
  }
}

function readCheckoutFailureCode(value: unknown): CheckoutFailureCode | null {
  return typeof value === "string" && value !== "uncoded"
    && (CHECKOUT_FAILURE_CODES as readonly string[]).includes(value)
    ? value as CheckoutFailureCode
    : null;
}

export async function createBillingPortalSession(client: BillingClient = supabase): Promise<BillingResult<{ url: string }>> {
  if (!client) return { success: false, error: "Billing is unavailable because Supabase is not configured." };

  try {
    const { data, error } = await client.functions.invoke<BillingPortalResponse>("create-polar-customer-portal", {
      timeout: 30_000,
      body: {},
    });

    if (error) return { success: false, error: await readFunctionError(error, "Unable to open billing management.") };
    if (data?.error) return { success: false, error: data.error };
    const url = readBillingPortalUrl(data);
    if (!url) return { success: false, error: "Billing management did not return a redirect URL." };

    return { success: true, data: { url } };
  } catch (error) {
    return { success: false, error: error instanceof Error && error.message ? error.message : "Unable to open billing management." };
  }
}

export async function redeemTrialCoupon(
  code: string,
  client: BillingClient = supabase,
): Promise<CouponRedemptionResult> {
  if (!client) {
    return {
      success: false,
      code: "coupon_unavailable",
      error: "Trial code redemption is unavailable because Supabase is not configured.",
    };
  }

  try {
    const { data, error } = await invokeCouponWithTimeout(client, code);

    if (error) return readCouponFunctionFailure(error);
    if (isRecord(data) && typeof data.error === "string") {
      return {
        success: false,
        code: readCouponFailureCode(data.code),
        error: data.error,
      };
    }
    const redemption = readCouponRedemption(data?.redemption);
    return redemption
      ? { success: true, data: redemption }
      : {
        success: false,
        code: "coupon_unavailable",
        error: "Trial code redemption returned an invalid response.",
      };
  } catch (error) {
    return {
      success: false,
      code: "coupon_unavailable",
      error: error instanceof Error && error.message ? error.message : "Unable to redeem the trial code.",
    };
  }
}

async function invokeCouponWithTimeout(
  client: NonNullable<BillingClient>,
  code: string,
): Promise<{ readonly data: CouponRedemptionResponse | null; readonly error: unknown }> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new Error("Trial code redemption timed out."));
    }, COUPON_REDEMPTION_TIMEOUT_MS);
  });

  try {
    return await Promise.race([
      client.functions.invoke<CouponRedemptionResponse>("redeem-coupon", {
        body: { code, trialActivation: "explicit-v1" },
        signal: controller.signal,
        timeout: COUPON_REDEMPTION_TIMEOUT_MS,
      }),
      timeout,
    ]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

type JsonResponseLike = {
  readonly json: () => Promise<unknown>;
};

async function readFunctionError(error: unknown, fallback: string): Promise<string> {
  const body = await readFunctionErrorBody(error);
  return readErrorMessage(body) ?? fallback;
}

async function readCouponFunctionFailure(error: unknown): Promise<CouponRedemptionResult> {
  const body = await readFunctionErrorBody(error);
  return {
    success: false,
    code: isRecord(body) ? readCouponFailureCode(body.code) : "coupon_unavailable",
    error: readErrorMessage(body) ?? "Unable to redeem the trial code.",
  };
}

async function readFunctionErrorBody(error: unknown): Promise<unknown> {
  if (!isRecord(error)) return null;
  const context = error.context;
  if (!isJsonResponseLike(context)) return null;
  try {
    return await context.json();
  } catch {
    return null;
  }
}

function readBillingPortalUrl(data: BillingPortalResponse | null): string | null {
  return readNonEmptyString(data?.url)
    ?? readNonEmptyString(data?.customer_portal_url)
    ?? readNonEmptyString(data?.customerPortalUrl);
}

function readErrorMessage(body: unknown): string | null {
  if (!isRecord(body)) return null;
  return readNonEmptyString(body.error);
}

function readCouponFailureCode(value: unknown): CouponRedemptionFailureCode {
  switch (value) {
    case "coupon_invalid":
    case "coupon_inactive":
    case "coupon_not_started":
    case "coupon_expired":
    case "coupon_exhausted":
    case "coupon_rate_limited":
    case "coupon_already_subscribed":
    case "coupon_own_invite":
    case "coupon_invite_new_accounts_only":
    case "full_account_required":
    case "sign_in_required":
    case "coupon_unavailable":
      return value;
    default:
      return "coupon_unavailable";
  }
}

function readCouponRedemption(value: unknown): CouponRedemption | null {
  if (!isRecord(value)) return null;
  const status = value.status;
  const grantedDays = value.grantedDays;
  const trialEndsAt = value.trialEndsAt;
  const redeemedAt = value.redeemedAt;
  if ((status !== "redeemed" && status !== "already_redeemed")
    || typeof grantedDays !== "number"
    || !Number.isInteger(grantedDays)
    || grantedDays < 1
    || typeof trialEndsAt !== "string"
    || Number.isNaN(Date.parse(trialEndsAt))
    || typeof redeemedAt !== "string"
    || Number.isNaN(Date.parse(redeemedAt))) {
    return null;
  }
  return { status, grantedDays, trialEndsAt, redeemedAt };
}

function isJsonResponseLike(value: unknown): value is JsonResponseLike {
  return isRecord(value) && typeof value.json === "function";
}

function readNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isBillingClient(value: IndividualPricingQuote | BillingClient): value is NonNullable<BillingClient> {
  return isRecord(value) && "functions" in value;
}

function isBillingEntitlement(value: unknown): value is BillingEntitlement {
  if (!value || typeof value !== "object") return false;
  const entitlement = value as Partial<BillingEntitlement>;
  return entitlement.plan === "individual"
    && (entitlement.status === "trialing" || entitlement.status === "active" || entitlement.status === "locked")
    && (entitlement.accessSource === undefined
      || entitlement.accessSource === "standard_trial"
      || entitlement.accessSource === "promotion"
      || entitlement.accessSource === "subscription")
    && (entitlement.trialActivation === undefined || isCloudTrialActivation(entitlement.trialActivation))
    && typeof entitlement.canUseApp === "boolean"
    && hasValidBillingEntitlementOwnership(value);
}

function isCloudTrialActivation(value: unknown): value is CloudTrialActivation {
  if (!isRecord(value) || !["available", "started", "unavailable"].includes(String(value.state))) return false;
  const isTimestamp = (candidate: unknown) => candidate === null || (typeof candidate === "string" && Number.isFinite(Date.parse(candidate)));
  if (!isTimestamp(value.startedAt) || !isTimestamp(value.endsAt)) return false;
  if (value.state === "available") return value.startedAt === null && value.endsAt === null;
  if (value.state === "started") return typeof value.startedAt === "string" && typeof value.endsAt === "string" && Date.parse(value.endsAt) > Date.parse(value.startedAt);
  return true;
}

const LOWERCASE_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ORGANIZATION_NAME_MAX_LENGTH = 120;

function hasValidBillingEntitlementOwnership(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const owner = value.entitlementOwner;
  const organization = value.organization;
  if (owner === "organization") return isBillingEntitlementOrganization(organization);
  if (owner === "individual" || owner === undefined) return organization === undefined;
  return false;
}

function isBillingEntitlementOrganization(value: unknown): value is BillingEntitlementOrganization {
  if (!isRecord(value) || Array.isArray(value)) return false;
  return isLowercaseUuid(value.id)
    && isBillingOrganizationName(value.name)
    && isBillingEntitlementOrganizationRole(value.role)
    && isLowercaseUuid(value.seatId);
}

function isBillingEntitlementOrganizationRole(value: unknown): value is BillingEntitlementOrganizationRole {
  return value === "owner" || value === "admin" || value === "member";
}

function isLowercaseUuid(value: unknown): value is string {
  return typeof value === "string" && LOWERCASE_UUID_PATTERN.test(value);
}

function isBillingOrganizationName(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= ORGANIZATION_NAME_MAX_LENGTH
    && !hasControlCharacters(value);
}

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

function enrichBillingEntitlement(data: BillingEntitlementResponse | null | undefined): BillingEntitlement | undefined {
  const entitlement = data?.entitlement;
  if (!isBillingEntitlement(entitlement)) return entitlement;
  const deviceAccess = data?.deviceAccess ?? entitlement.deviceAccess;
  if (deviceAccess !== undefined && (!isCloudDeviceAccess(deviceAccess)
    || (!deviceAccess.allowed && entitlement.canUseApp))) return undefined;
  const firstYearOffer = readFirstYearOffer(data?.offer);
  return {
    ...entitlement,
    ...(isCloudDeviceAccess(data?.deviceAccess) ? { deviceAccess: data.deviceAccess } : {}),
    ...(Array.isArray(data?.cloudDevices) ? { cloudDevices: data.cloudDevices.flatMap(toCloudDeviceRecord) } : {}),
    ...(firstYearOffer ? { firstYearOffer } : {}),
  };
}

function readFirstYearOffer(value: unknown): FirstYearOffer | null {
  if (!isRecord(value)) return null;
  const isAmount = (amount: unknown): amount is number => typeof amount === "number" && Number.isInteger(amount) && amount > 0;
  if (typeof value.id !== "string" || !value.id || value.kind !== "first_year_yearly" || value.billingInterval !== "yearly"
    || value.currency !== "USD" || !isAmount(value.regularAmountMinor) || !isAmount(value.amountMinor)
    || !isAmount(value.monthlyAmountMinor) || value.amountMinor >= value.regularAmountMinor
    || typeof value.expiresAt !== "string" || !Number.isFinite(Date.parse(value.expiresAt))) return null;
  return {
    id: value.id,
    kind: "first_year_yearly",
    billingInterval: "yearly",
    currency: "USD",
    regularAmountMinor: value.regularAmountMinor,
    amountMinor: value.amountMinor,
    monthlyAmountMinor: value.monthlyAmountMinor,
    expiresAt: value.expiresAt,
  };
}

function isCloudDeviceAccess(value: unknown): value is CloudDeviceAccess {
  if (!isRecord(value)) return false;
  return typeof value.allowed === "boolean"
    && (value.reason === null || value.reason === "device_limit_reached" || value.reason === "invalid_device" || value.reason === "unavailable")
    && (value.message === null || typeof value.message === "string")
    && (value.activeDeviceCount === null || typeof value.activeDeviceCount === "number")
    && typeof value.maxActiveDevices === "number"
    && typeof value.activeWindowDays === "number"
    && (value.deviceId === null || typeof value.deviceId === "string");
}

function toCloudDeviceRecord(value: unknown): CloudDeviceRecord[] {
  if (!isRecord(value)) return [];
  if (
    typeof value.id !== "string"
    || typeof value.label !== "string"
    || typeof value.platform !== "string"
    || typeof value.firstSeenAt !== "string"
    || typeof value.lastSeenAt !== "string"
    || typeof value.isCurrent !== "boolean"
    || typeof value.isActive !== "boolean"
  ) {
    return [];
  }
  return [{
    id: value.id,
    label: value.label,
    platform: value.platform,
    appVersion: typeof value.appVersion === "string" ? value.appVersion : null,
    firstSeenAt: value.firstSeenAt,
    lastSeenAt: value.lastSeenAt,
    revokedAt: typeof value.revokedAt === "string" ? value.revokedAt : null,
    isCurrent: value.isCurrent,
    isActive: value.isActive,
  }];
}

/**
 * Reads without creating a code. A disabled or failed read hides the row.
 */
export async function fetchFriendInvite(client: BillingClient = supabase): Promise<FriendInviteResult> {
  return requestFriendInvite("read", client);
}

/** Creates the personal code only after the account explicitly asks to share. */
export async function createFriendInvite(client: BillingClient = supabase): Promise<FriendInviteResult> {
  const result = await requestFriendInvite("create", client);
  return result.kind === "ready" && result.invite.status === "uncreated" ? { kind: "unavailable" } : result;
}

async function requestFriendInvite(action: "read" | "create", client: BillingClient): Promise<FriendInviteResult> {
  if (!client) return { kind: "unavailable" };
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new Error("Friend invite read timed out."));
    }, FRIEND_INVITE_TIMEOUT_MS);
  });
  try {
    const { data, error } = await Promise.race([
      invokeEdgeFunction<unknown>(client, "friend-invite", {
        body: { action },
        signal: controller.signal,
        timeout: FRIEND_INVITE_TIMEOUT_MS,
      }),
      timeout,
    ]);
    if (error || !isRecord(data)) return { kind: "unavailable" };
    if (data.enabled === false) return { kind: "disabled" };
    const invite = readFriendInvite(data.invite);
    return data.enabled === true && invite ? { kind: "ready", invite } : { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

function readFriendInvite(value: unknown): FriendInvite | null {
  if (!isRecord(value)) return null;
  const { code, codeEntryUntil, durationDays, claimedCount, maxClaims, expiresAt, status, claims } = value;
  const uncreated = status === "uncreated" && code === null && expiresAt === null && claimedCount === 0
    && Array.isArray(claims) && claims.length === 0;
  if (
    (!uncreated && (typeof code !== "string" || !/^[A-Z0-9][A-Z0-9-]{7,63}$/u.test(code)))
    || typeof durationDays !== "number" || !Number.isInteger(durationDays) || durationDays < 1
    || typeof claimedCount !== "number" || !Number.isInteger(claimedCount) || claimedCount < 0
    || typeof maxClaims !== "number" || !Number.isInteger(maxClaims) || maxClaims < 1
    || (!uncreated && (typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt))))
    || (!uncreated && status !== "active" && status !== "exhausted" && status !== "expired" && status !== "inactive")
  ) {
    return null;
  }
  const readClaims = Array.isArray(claims) ? claims.flatMap((claim): FriendInviteClaim[] => (
    isRecord(claim) && typeof claim.claimedAt === "string" && Number.isFinite(Date.parse(claim.claimedAt))
      ? [{ claimedAt: claim.claimedAt }]
      : []
  )) : [];
  return {
    code,
    codeEntryUntil: typeof codeEntryUntil === "string" && Number.isFinite(Date.parse(codeEntryUntil)) ? codeEntryUntil : null,
    durationDays,
    claimedCount,
    maxClaims,
    expiresAt,
    status,
    claims: readClaims,
  };
}
