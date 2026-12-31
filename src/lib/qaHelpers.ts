export interface CustomerRegistrationInput {
  first_name: string;
  last_name?: string;
  phone: string;
  email?: string;
  location?: string;
}

export interface CustomerRegistrationResult {
  valid: boolean;
  error?: string;
  payload?: {
    first_name: string;
    last_name: string;
    name: string;
    phone: string;
    email: string | null;
    location: string | null;
  };
}

export function splitFullName(fullName?: string | null): { first_name: string; last_name: string } {
  const cleaned = String(fullName || "").trim().replace(/\s+/g, " ");
  if (!cleaned) return { first_name: "", last_name: "" };
  const parts = cleaned.split(" ");
  return {
    first_name: parts[0] || "",
    last_name: parts.slice(1).join(" "),
  };
}

export function validateCustomerRegistration(input: CustomerRegistrationInput): CustomerRegistrationResult {
  const firstName = String(input.first_name || "").trim();
  const lastName = String(input.last_name || "").trim();
  const phone = String(input.phone || "").trim();
  const email = String(input.email || "").trim();
  const location = String(input.location || "").trim();

  if (!firstName) {
    return { valid: false, error: "First name is required." };
  }
  if (!phone || phone.replace(/\D/g, "").length < 7) {
    return { valid: false, error: "A valid phone number is required." };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, error: "Please enter a valid email address." };
  }

  return {
    valid: true,
    payload: {
      first_name: firstName,
      last_name: lastName,
      name: `${firstName}${lastName ? ` ${lastName}` : ""}`.trim(),
      phone,
      email: email || null,
      location: location || null,
    },
  };
}

/**
 * Extracts deduplicated declared colour names from BOTH product.colors AND product.variants[].
 */
export function extractProductColors(product: any): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const pushColor = (raw: unknown) => {
    if (typeof raw !== "string") return;
    for (const part of raw.split(/[,/|&]+/)) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(cleaned);
      }
    }
  };

  const colorList = Array.isArray(product?.colors)
    ? product.colors
    : typeof product?.colors === "string"
      ? [product.colors]
      : [];
  for (const c of colorList) pushColor(c);

  if (Array.isArray(product?.variants)) {
    for (const v of product.variants) {
      if (v && typeof v === "object") {
        pushColor((v as any).color ?? (v as any).colour);
      }
    }
  }

  return out;
}
