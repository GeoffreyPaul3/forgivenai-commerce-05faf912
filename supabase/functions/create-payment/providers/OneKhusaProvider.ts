import { PaymentProvider, InitializePaymentParams, InitializePaymentResponse, VerifyPaymentParams, VerifyPaymentResponse, WebhookResponse } from "./ProviderInterface.ts";

// Base URLs — switch to live when ONEKHUSA_ENV=live
const SANDBOX_BASE = "https://api.onekhusa.com/sandbox/v1";
const LIVE_BASE    = "https://api.onekhusa.com/live/v1";
const CHECKOUT_BASE = "https://checkout.onekhusa.com";

export class OneKhusaProvider implements PaymentProvider {
  private apiKey: string;
  private apiSecret: string;
  private organisationId: string;
  private merchantAccountNumber: string;
  private baseUrl: string;
  private envLabel: "live" | "sandbox";
  private envWasUnset: boolean;

  constructor() {
    this.apiKey                = (Deno.env.get("ONEKHUSA_API_KEY") || "").trim();
    this.apiSecret             = (Deno.env.get("ONEKHUSA_API_SECRET") || "").trim();
    this.organisationId        = (Deno.env.get("ONEKHUSA_ORG_ID") || "").trim();
    this.merchantAccountNumber = (Deno.env.get("ONEKHUSA_MERCHANT_ACCOUNT_NUMBER") || "").trim();

    const rawEnv = (Deno.env.get("ONEKHUSA_ENV") || "").trim().toLowerCase();
    const isExplicitLive = rawEnv === "live" || rawEnv === "prod" || rawEnv === "production";
    const isExplicitSandbox = rawEnv === "sandbox" || rawEnv === "test" || rawEnv === "testing";

    this.envWasUnset = !rawEnv;
    this.envLabel = isExplicitLive ? "live" : "sandbox";
    this.baseUrl = isExplicitLive ? LIVE_BASE : SANDBOX_BASE;
    if (!isExplicitLive && !isExplicitSandbox && rawEnv) {
      console.warn(`Unexpected ONEKHUSA_ENV="${rawEnv}"; defaulting to sandbox. Use "live" for production.`);
    }
  }

  getProviderName(): string {
    return "onekhusa";
  }

  private validateConfig() {
    const missing: string[] = [];
    if (!this.apiKey)               missing.push("ONEKHUSA_API_KEY");
    if (!this.apiSecret)            missing.push("ONEKHUSA_API_SECRET");
    if (!this.organisationId)       missing.push("ONEKHUSA_ORG_ID");
    if (!this.merchantAccountNumber) missing.push("ONEKHUSA_MERCHANT_ACCOUNT_NUMBER");
    if (missing.length > 0) {
      throw new Error(`OneKhusa configuration missing: ${missing.join(", ")}. Please set these in Supabase Function Secrets.`);
    }
  }

  private async fetchWithRetry(url: string, init: RequestInit, attempts = 2): Promise<Response> {
    let lastErr: unknown;
    for (let i = 1; i <= attempts; i++) {
      try {
        const res = await fetch(url, {
          ...init,
          signal: AbortSignal.timeout(15000),
        });
        if ((res.status === 502 || res.status === 504) && i < attempts) {
          await new Promise((r) => setTimeout(r, 600 * i));
          continue;
        }
        return res;
      } catch (err) {
        lastErr = err;
        if (i < attempts) {
          await new Promise((r) => setTimeout(r, 600 * i));
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  private async requestAccessToken(baseUrl: string, envName: "live" | "sandbox"): Promise<{ ok: boolean; status: number; data: any; token?: string }> {
    const merchantAcctNum = Number(this.merchantAccountNumber.replace(/\s+/g, ""));
    if (!Number.isFinite(merchantAcctNum) || merchantAcctNum <= 0) {
      throw new Error("OneKhusa Auth Error: ONEKHUSA_MERCHANT_ACCOUNT_NUMBER must be a valid numeric account number.");
    }

    const body = {
      apiKey: this.apiKey,
      apiSecret: this.apiSecret,
      organisationId: this.organisationId,
      merchantAccountNumber: merchantAcctNum,
    };

    console.log("OneKhusa getAccessToken request:", JSON.stringify({
      env: envName,
      organisationId: this.organisationId,
      merchantAccountNumber: merchantAcctNum,
    }));

    const response = await this.fetchWithRetry(`${baseUrl}/account/getAccessToken`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
      },
      body: JSON.stringify(body),
    });

    const data = await response.json().catch(() => ({}));
    console.log(`OneKhusa getAccessToken [${envName}] status=${response.status} hasToken=${Boolean(data?.accessToken || data?.data?.accessToken)}`);

    const token = data?.accessToken || data?.AccessToken || data?.data?.accessToken || data?.data?.AccessToken;
    return { ok: response.ok && Boolean(token), status: response.status, data, token };
  }

  /**
   * Step 1: Get an access token from OneKhusa.
   * POST /account/getAccessToken
   * Body: { apiKey, apiSecret, organisationId, merchantAccountNumber }
   * Returns: { accessToken, expiresOn, expiryInMinutes }
   */
  private async getAccessToken(): Promise<{ token: string; activeBaseUrl: string; activeEnv: "live" | "sandbox" }> {
    this.validateConfig();

    const primary = await this.requestAccessToken(this.baseUrl, this.envLabel);
    if (primary.ok && primary.token) {
      return { token: primary.token, activeBaseUrl: this.baseUrl, activeEnv: this.envLabel };
    }

    // If ONEKHUSA_ENV was left unset and OneKhusa's sandbox gateway is down (503 maintenance),
    // try live only in case production credentials were configured without ONEKHUSA_ENV=live.
    if (this.envWasUnset && this.baseUrl === SANDBOX_BASE && (primary.status === 503 || primary.status === 502 || primary.status === 504)) {
      console.warn(`OneKhusa sandbox returned ${primary.status} while ONEKHUSA_ENV is unset; checking live endpoint...`);
      const liveAttempt = await this.requestAccessToken(LIVE_BASE, "live");
      if (liveAttempt.ok && liveAttempt.token) {
        console.log("✅ OneKhusa live auth succeeded while sandbox was under maintenance.");
        this.baseUrl = LIVE_BASE;
        this.envLabel = "live";
        return { token: liveAttempt.token, activeBaseUrl: LIVE_BASE, activeEnv: "live" };
      }
      const primaryDetail = primary.data?.detail || primary.data?.message || primary.data?.error || `HTTP ${primary.status}`;
      const liveDetail = liveAttempt.data?.detail || liveAttempt.data?.message || liveAttempt.data?.error || `HTTP ${liveAttempt.status}`;
      throw new Error(
        `OneKhusa Auth Error: Sandbox returned ${primaryDetail} (503 maintenance) and live check failed (${liveDetail}). Set ONEKHUSA_ENV=live with live credentials or retry after OneKhusa sandbox maintenance.`
      );
    }

    const detail = primary.data?.detail || primary.data?.message || primary.data?.error || `Auth failed [${primary.status}]`;
    const errors = Array.isArray(primary.data?.errors) ? ` Errors: ${primary.data.errors.join(", ")}` : "";
    const envHint = this.envLabel === "sandbox" && primary.status === 503
      ? " (sandbox under maintenance — set ONEKHUSA_ENV=live in Supabase Secrets if using production credentials)"
      : "";
    throw new Error(`OneKhusa Auth Error [${this.envLabel}]: ${detail}${errors}${envHint}`);
  }

  /**
   * Initiate a checkout payment.
   * POST /checkout/rtp/initiate
   * Docs: https://docs.onekhusa.com/api-reference/collections/request-to-pay-checkout
   *
   * On success, returns paymentTransactionId which is appended to
   * https://checkout.onekhusa.com/requestToPay/initiate?ptid={paymentTransactionId}
   */
  async initializePayment(params: InitializePaymentParams): Promise<InitializePaymentResponse> {
    const { token: accessToken, activeBaseUrl, activeEnv } = await this.getAccessToken();

    // Build a unique idempotency key from the tx_ref
    const idempotencyKey = `FSC-${params.tx_ref}`;

    const callbackUrl = params.callback_url || "";
    const successUrl  = params.return_url   || "https://www.forgivenshoppingcentre.com";
    const failureUrl  = params.return_url   || "https://www.forgivenshoppingcentre.com";

    // Checkout RTP endpoint per docs:
    // POST /checkout/rtp/initiate
    // Docs: https://docs.onekhusa.com/api-reference/collections/request-to-pay-checkout
    const rtpBody = {
      authentication: {
        apiKey: this.apiKey,
        apiSecret: this.apiSecret,
      },
      merchant: {
        organisationId: this.organisationId,
        merchantAccountNumber: Number(this.merchantAccountNumber.replace(/\s+/g, "")),
      },
      payment: {
        sourceReferenceNumber: params.tx_ref,
        description: (params.title || params.description || "Forgiven Shopping Centre Order")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 100),
        amount: Number(params.amount),
      },
      route: {
        successRedirectionUrl: successUrl,
        failureRedirectionUrl: failureUrl,
        callbackApiUrl: callbackUrl || successUrl,
      }
    };

    console.log("OneKhusa checkout/rtp/initiate:", JSON.stringify({
      env: activeEnv,
      tx_ref: params.tx_ref,
      amount: rtpBody.payment.amount,
      merchantAccountNumber: rtpBody.merchant.merchantAccountNumber,
    }));

    const response = await this.fetchWithRetry(`${activeBaseUrl}/checkout/rtp/initiate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": `Bearer ${accessToken}`,
        "X-Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(rtpBody),
    });

    const data = await response.json().catch(() => ({}));
    console.log(`OneKhusa requestToPay [${activeEnv}] response [${response.status}]:`, JSON.stringify(data));

    if (!response.ok) {
      const detail = data?.detail || data?.message || data?.error || `OneKhusa RTP init failed [${response.status}]`;
      const errors = Array.isArray(data?.errors) ? ` Errors: ${data.errors.join(", ")}` : "";
      console.error("OneKhusa initializePayment error:", JSON.stringify(data));
      throw new Error(`${detail}${errors}`);
    }

    // Response fields:
    // - timedAccountNumber: TAN for direct mobile money / bank transfers
    // - paymentTransactionId: PTID used to redirect to the hosted checkout page
    const timedAccountNumber =
      data?.timedAccountNumber ?? data?.TimedAccountNumber ?? data?.data?.timedAccountNumber ?? data?.data?.TimedAccountNumber;
    const paymentTransactionId =
      data?.paymentTransactionId ?? data?.PaymentTransactionId ?? data?.data?.paymentTransactionId ?? data?.data?.PaymentTransactionId;
    const directCheckoutUrl =
      data?.checkoutUrl ?? data?.CheckoutUrl ?? data?.data?.checkoutUrl ?? data?.data?.CheckoutUrl;

    // The hosted checkout URL (per OneKhusa docs):
    // https://checkout.onekhusa.com/requestToPay/initiate?ptid={paymentTransactionId}
    // The TAN is for customers who prefer to pay via their own bank/MNO app directly.
    const checkoutUrl = directCheckoutUrl
      || (paymentTransactionId ? `${CHECKOUT_BASE}/requestToPay/initiate?ptid=${paymentTransactionId}` : null)
      || (timedAccountNumber ? `${CHECKOUT_BASE}/requestToPay/initiate?ptid=${timedAccountNumber}` : null);

    if (!checkoutUrl) {
      console.error("OneKhusa RTP response missing paymentTransactionId and timedAccountNumber:", JSON.stringify(data));
      throw new Error("OneKhusa did not return a paymentTransactionId or timedAccountNumber to build a checkout URL.");
    }

    console.log(`✅ OneKhusa checkout URL (${activeEnv}): ${checkoutUrl} (TAN: ${timedAccountNumber}, PTID: ${paymentTransactionId})`);

    return {
      success: true,
      checkout_url: checkoutUrl,
      tx_ref: params.tx_ref,
      extra: {
        timedAccountNumber,
        paymentTransactionId,
        expiryDate: data?.expiryDate ?? data?.ExpiryDate,
        expiryInMinutes: data?.expiryInMinutes ?? data?.ExpiryInMinutes,
        merchantAccountNumber: data?.merchantAccountNumber ?? data?.MerchantAccountNumber,
        environment: activeEnv,
      },
    };
  }

  /**
   * Verify a payment by its reference.
   * Prefers the paymentTransactionId (PTID) stored as external_reference on the order,
   * because OneKhusa's verification endpoint is keyed by PTID, not sourceReferenceNumber.
   * Falls back to tx_ref if no PTID is available.
   */
  async verifyPayment(params: VerifyPaymentParams): Promise<VerifyPaymentResponse> {
    try {
      const { token: accessToken, activeBaseUrl } = await this.getAccessToken();

      // Prefer PTID for verification — OneKhusa keys its status endpoint by PTID
      const lookupId = params.ptid || params.tx_ref;
      console.log(`OneKhusa verifyPayment: looking up by ${params.ptid ? "PTID" : "tx_ref"} = ${lookupId}`);

      const response = await this.fetchWithRetry(`${activeBaseUrl}/checkout/rtp/${lookupId}`, {
        method: "GET",
        headers: {
          "Accept": "application/json",
          "Authorization": `Bearer ${accessToken}`,
        },
      });

      const data = await response.json().catch(() => ({}));
      console.log(`OneKhusa verifyPayment response [${response.status}]:`, JSON.stringify(data));

      if (!response.ok) {
        console.warn(`OneKhusa verifyPayment failed [${response.status}]:`, data);
        // If we used tx_ref and it failed, the PTID may not have been stored yet — return unknown
        return { status: "unknown", data };
      }

      const externalStatus = String(
        data?.data?.status || data?.status || "unknown"
      ).toLowerCase();

      console.log(`OneKhusa raw status string: "${externalStatus}"`);

      let paymentStatus: VerifyPaymentResponse["status"] = "unknown";
      if (["successful", "success", "paid", "completed", "approved"].includes(externalStatus)) {
        paymentStatus = "paid";
      } else if (["failed", "reversed", "declined", "error"].includes(externalStatus)) {
        paymentStatus = "failed";
      } else if (externalStatus === "pending" || externalStatus === "processing") {
        paymentStatus = "pending";
      } else if (externalStatus === "cancelled" || externalStatus === "canceled") {
        paymentStatus = "cancelled";
      }

      return {
        status: paymentStatus,
        external_reference: data?.data?.paymentTransactionId || data?.data?.transactionId || data?.paymentTransactionId,
        amount: data?.data?.amount,
        data,
      };
    } catch (err: any) {
      console.error("OneKhusa verifyPayment exception:", err.message);
      return { status: "unknown", data: { error: err.message } };
    }
  }

  /**
   * Handle incoming webhook notification from OneKhusa.
   * OneKhusa sends payrequest.success or similar events.
   */
  async handleWebhook(req: Request): Promise<WebhookResponse> {
    try {
      const rawBody = await req.text();
      const body = rawBody ? JSON.parse(rawBody) : {};

      // OneKhusa RTP webhook payload
      const eventType = body?.event || body?.eventType || "";
      
      // The actual tx_ref we sent is stored in metaData.ReferenceNumber.
      // sourceReferenceNumber in the webhook is the mobile network's reference (like RZ260625EKZ9)
      const txRef =
        body?.metaData?.ReferenceNumber ||
        body?.data?.sourceReferenceNumber ||
        body?.sourceReferenceNumber ||
        body?.data?.paymentTransactionId ||
        body?.paymentTransactionId;

      // The status is stored in transactionStatusCode ("S" for Success, "F" for Failed)
      const statusStr = String(
        body?.transactionStatusCode || body?.data?.status || body?.status || "unknown"
      ).toUpperCase();

      let paymentStatus: WebhookResponse["status"] = "unknown";
      if (["S", "SUCCESSFUL", "SUCCESS", "PAID", "COMPLETED"].includes(statusStr) ||
          eventType === "payrequest.success") {
        paymentStatus = "paid";
      } else if (["F", "FAILED", "REVERSED"].includes(statusStr) || eventType === "payrequest.failed" || eventType === "payrequest.reversed") {
        paymentStatus = "failed";
      } else if (statusStr === "P" || statusStr === "PENDING") {
        paymentStatus = "pending";
      }

      console.log(`OneKhusa webhook received: event=${eventType}, tx_ref=${txRef}, status=${paymentStatus}, raw_status=${statusStr}`);

      return {
        success: true,
        tx_ref: txRef,
        status: paymentStatus,
        external_reference: body?.transactionReferenceNumber || body?.data?.paymentTransactionId,
        raw_body: rawBody,
      };
    } catch (err: any) {
      console.error("OneKhusa webhook parse error:", err.message);
      return { success: false, error: err.message };
    }
  }
}
