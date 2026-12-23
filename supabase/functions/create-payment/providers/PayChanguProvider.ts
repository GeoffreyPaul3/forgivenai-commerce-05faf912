import { PaymentProvider, InitializePaymentParams, InitializePaymentResponse, VerifyPaymentParams, VerifyPaymentResponse, WebhookResponse } from "./ProviderInterface.ts";

export class PayChanguProvider implements PaymentProvider {
  private getSecretKey(): string {
    const key = Deno.env.get("PAYCHANGU_SECRET_KEY");
    if (!key) throw new Error("PAYCHANGU_SECRET_KEY not configured");
    return key;
  }

  getProviderName(): string {
    return 'paychangu';
  }

  async initializePayment(params: InitializePaymentParams): Promise<InitializePaymentResponse> {
    const secretKey = this.getSecretKey();
    const numericAmount = Number(params.amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new Error(`Invalid payment amount: ${params.amount}`);
    }

    const nameParts = String(params.first_name || "").trim().split(/\s+/).filter(Boolean);
    const firstName = nameParts[0] || "Valued";
    const lastName = String(params.last_name || "").trim() || nameParts.slice(1).join(" ") || "Customer";
    const cleanEmail = String(params.email || "").trim();
    const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

    const payload: Record<string, unknown> = {
      amount: Number.isInteger(numericAmount) ? String(numericAmount) : numericAmount.toFixed(2),
      currency: params.currency || "MWK",
      first_name: firstName,
      last_name: lastName,
      callback_url: params.callback_url,
      return_url: params.return_url,
      tx_ref: params.tx_ref,
      customization: {
        title: (params.title || "Forgiven Shopping Centre Order").slice(0, 60),
        description: (params.description || "Payment for your order").slice(0, 120),
      },
      meta: {
        order_id: params.order_id || "",
      },
    };
    if (hasValidEmail) {
      payload.email = cleanEmail;
    }

    const response = await fetch("https://api.paychangu.com/payment", {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    const data = await response.json();
    if (!response.ok) {
      console.error("PayChangu error:", data);
      throw new Error(data?.message || `PayChangu error [${response.status}]`);
    }

    const checkoutUrl = data?.data?.checkout_url || data?.checkout_url;
    if (!checkoutUrl) {
      console.error("PayChangu missing checkout_url:", data);
      throw new Error(data?.message || "PayChangu did not return a checkout_url");
    }

    return {
      success: true,
      checkout_url: checkoutUrl,
      tx_ref: data?.data?.data?.tx_ref || data?.data?.tx_ref || params.tx_ref,
    };
  }

  async verifyPayment(params: VerifyPaymentParams): Promise<VerifyPaymentResponse> {
    const secretKey = this.getSecretKey();
    const response = await fetch(`https://api.paychangu.com/verify-payment/${encodeURIComponent(params.tx_ref)}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${secretKey}`,
      },
      signal: AbortSignal.timeout(15000),
    });

    const data = await response.json();
    if (!response.ok) {
      console.error("PayChangu verify error:", data);
      throw new Error(data?.message || `Verification error [${response.status}]`);
    }

    // PayChangu wraps the transaction in { status: "success", data: { status: "success" | "pending" | ... } }.
    // Never fall back to top-level data.status unless no nested data object exists, so unpaid links aren't marked paid.
    const rawTxStatus =
      data?.data && typeof data.data === "object"
        ? data.data.status
        : data?.tx_ref
          ? data.status
          : "unknown";
    const externalStatus = String(rawTxStatus || "unknown").toLowerCase();
    const paymentStatus = (
      ["success", "successful", "paid", "completed"].includes(externalStatus)
        ? "paid"
        : externalStatus
    ) as 'paid' | 'pending' | 'failed' | 'cancelled' | 'unknown';

    return {
      status: paymentStatus,
      data,
    };
  }

  async handleWebhook(req: Request): Promise<WebhookResponse> {
    try {
      const rawBody = await req.text();
      const webhookSecret = Deno.env.get("PAYCHANGU_WEBHOOK_SECRET");
      if (webhookSecret) {
        const sigHeader = req.headers.get("Signature") || req.headers.get("x-paychangu-signature") || "";
        if (!sigHeader) {
          return { success: false, error: "Missing PayChangu webhook signature" };
        }
        const key = await crypto.subtle.importKey(
          "raw",
          new TextEncoder().encode(webhookSecret),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"]
        );
        const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
        const expectedHex = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, "0")).join("");
        if (expectedHex.toLowerCase() !== sigHeader.trim().toLowerCase()) {
          return { success: false, error: "Invalid PayChangu webhook signature" };
        }
      }

      const body = rawBody ? JSON.parse(rawBody) : {};
      const tx_ref = body?.data?.tx_ref || body?.tx_ref || body?.reference;
      const rawStatus = String(body?.data?.status || body?.status || "unknown").toLowerCase();
      const paymentStatus = (
        ["success", "successful", "paid", "completed"].includes(rawStatus)
          ? "paid"
          : rawStatus
      ) as 'paid' | 'pending' | 'failed' | 'cancelled' | 'unknown';

      return {
        success: Boolean(tx_ref),
        tx_ref,
        status: paymentStatus,
        raw_body: rawBody,
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }
}
