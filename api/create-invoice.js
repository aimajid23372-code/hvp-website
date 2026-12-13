const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const COURSES = {
  bundle: { amount: 999 },
  short: { amount: 499 },
  long: { amount: 799 },
  "ai-kids-comedy": { amount: 399 },
  kids: { amount: 399 },
  "2d-animation": { amount: 399 },
  "snake-comedy": { amount: 299 },
};

const BUILTIN_PROMOS = {
  HVB650: { type: "fixed", value: 349, courses: ["bundle"] }, // Bundle ONLY: 999 - 349 = 650
  HVB50: { type: "fixed", value: 50, courses: null },         // All courses: -50 (no stacking)
};
const BLOCKED_PROMOS = new Set(["TEST10", "LAUNCH10", "SHORT445"]);

function normalizeCourseSlug(raw) {
  const c = String(raw || "").trim().toLowerCase();
  if (c === "kids" || c === "course-ai-kids-comedy") return "ai-kids-comedy";
  if (c === "course-bundle") return "bundle";
  if (c === "course-short") return "short";
  if (c === "course-long") return "long";
  if (c === "course-2d-animation") return "2d-animation";
  if (c === "course-snake-comedy") return "snake-comedy";
  return c;
}

async function resolveBaseAmount(course) {
  let baseAmount = COURSES[course] ? COURSES[course].amount : 0;
  try {
    const { data: cmsRow } = await supabase.from("settings").select("value").eq("key", "hvb_cms_state").maybeSingle();
    if (cmsRow && cmsRow.value) {
      const parsed = typeof cmsRow.value === "string" ? JSON.parse(cmsRow.value) : cmsRow.value;
      if (parsed && Array.isArray(parsed.courses)) {
        const hit = parsed.courses.find((c) => {
          const cid = normalizeCourseSlug(c.id);
          const cslug = normalizeCourseSlug(c.slug);
          return cid === course || cslug === course;
        });
        if (hit && Number(hit.price) > 0) baseAmount = Number(hit.price);
      }
    }
  } catch (e) {}
  if (!baseAmount || baseAmount < 1) {
    try {
      const { data: prod } = await supabase.from("products").select("price, active").eq("slug", course).maybeSingle();
      if (prod && prod.active === false) return { error: "এই কোর্সটি এখন Enroll করা যাচ্ছে না" };
      if (prod && Number(prod.price) > 0) baseAmount = Number(prod.price);
    } catch (e) {}
  }
  return { baseAmount };
}

async function evaluatePromo(promoCode, course, baseAmount) {
  const code = String(promoCode || "").trim().toUpperCase();
  if (!code) return { valid: false, code: "", baseAmount, discount: 0, finalAmount: baseAmount, message: "" };
  // Block multi-code stacking attempts (e.g., "HVB650 HVB50" or "HVB650,HVB50")
  if (/[\s,+|;&/]/.test(code)) {
    return { valid: false, code, baseAmount, discount: 0, finalAmount: baseAmount, message: "একসাথে একাধিক কুপন ব্যবহার করা যাবে না" };
  }
  if (BLOCKED_PROMOS.has(code)) {
    return { valid: false, code, baseAmount, discount: 0, finalAmount: baseAmount, message: "এই কুপন কোডটি আর সক্রিয় নয়" };
  }
  // 1) Check Supabase promo_codes table first
  try {
    const { data: promo } = await supabase.from("promo_codes").select("*").eq("code", code).eq("active", true).maybeSingle();
    if (promo) {
      if (promo.allowed_courses) {
        const allowed = String(promo.allowed_courses).split(",").map((s) => normalizeCourseSlug(s));
        if (!allowed.includes(course)) {
          return { valid: false, code, baseAmount, discount: 0, finalAmount: baseAmount, message: "এই কুপনটি এই কোর্সের জন্য প্রযোজ্য নয়" };
        }
      }
      if (Number(promo.discount_amount) > 0) {
        const finalAmt = Math.max(99, baseAmount - Number(promo.discount_amount));
        const disc = Math.max(0, baseAmount - finalAmt);
        return { valid: true, code, baseAmount, discount: disc, finalAmount: finalAmt, message: "✓ ৳" + disc + " ছাড় যুক্ত হয়েছে!" };
      }
      if (Number(promo.discount_percent) > 0) {
        const disc = Math.round((baseAmount * Number(promo.discount_percent)) / 100);
        const finalAmt = Math.max(99, baseAmount - disc);
        return { valid: true, code, baseAmount, discount: baseAmount - finalAmt, finalAmount: finalAmt, message: "✓ " + promo.discount_percent + "% ছাড় যুক্ত হয়েছে!" };
      }
    }
  } catch (e) {}
  // 2) Built-in course-scoped promos
  const rule = BUILTIN_PROMOS[code];
  if (!rule) {
    return { valid: false, code, baseAmount, discount: 0, finalAmount: baseAmount, message: "সঠিক কুপন কোড নয়" };
  }
  if (Array.isArray(rule.courses) && !rule.courses.includes(course)) {
    const scopeMsg = code === "HVB650"
      ? "HVB650 কুপনটি শুধুমাত্র Long + Short বান্ডেল কোর্সের জন্য প্রযোজ্য"
      : "এই কুপনটি এই কোর্সের জন্য প্রযোজ্য নয়";
    return { valid: false, code, baseAmount, discount: 0, finalAmount: baseAmount, message: scopeMsg };
  }
  const disc = rule.type === "percent" ? Math.round((baseAmount * rule.value) / 100) : rule.value;
  const finalAmt = Math.max(99, baseAmount - disc);
  const actualDisc = Math.max(0, baseAmount - finalAmt);
  return { valid: true, code, baseAmount, discount: actualDisc, finalAmount: finalAmt, message: "✓ ৳" + actualDisc + " ছাড় যুক্ত হয়েছে!" };
}

function extractPaymentUrl(data) {
  if (!data || typeof data !== "object") return null;
  const nested = data.data && typeof data.data === "object" ? data.data : {};
  return (
    data.payment_url || data.paymentUrl || data.checkout_url || data.checkoutUrl ||
    data.invoice_url || data.redirect_url || data.url || data.link ||
    nested.payment_url || nested.checkout_url || nested.url || null
  );
}

function extractInvoiceId(data, fallbackId) {
  if (data && typeof data === "object") {
    const nested = data.data && typeof data.data === "object" ? data.data : {};
    const direct = data.invoice_id || data.payment_id || data.id || data.order_id || nested.invoice_id || nested.payment_id || nested.id;
    if (direct) return String(direct);
    const url = extractPaymentUrl(data);
    if (url) {
      const parts = String(url).split("?")[0].split("/").filter(Boolean);
      if (parts.length) return parts[parts.length - 1];
    }
  }
  return fallbackId;
}

async function emailFromToken(token) {
  if (!token) return null;
  try {
    const r = await fetch(process.env.SUPABASE_URL + "/auth/v1/user", {
      headers: { apikey: process.env.SUPABASE_ANON_KEY || "", Authorization: "Bearer " + token },
    });
    if (!r.ok) return null;
    const u = await r.json();
    return u && u.email ? String(u.email).toLowerCase() : null;
  } catch (err) { return null; }
}

module.exports = async (req, res) => {
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const body = req.body || {};
    const action = body.action;
    const promoCode = String(body.promoCode || body.promo_code || body.coupon || body.coupon_code || "").trim().toUpperCase();

    if (action === "checkPromo") {
      const checkCourse = normalizeCourseSlug(body.course || body.product || body.product_id || body.course_id || "");
      const resolved = await resolveBaseAmount(checkCourse);
      if (resolved.error || !resolved.baseAmount) {
        return res.status(200).json({ valid: false, message: resolved.error || "কোর্স পাওয়া যায়নি" });
      }
      const ev = await evaluatePromo(promoCode, checkCourse, resolved.baseAmount);
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json(ev);
    }

    const rawCourse = String(body.course || body.product || body.product_id || body.course_id || "").trim();
    const course = normalizeCourseSlug(rawCourse);
    const name = String(body.name || body.customer_name || body.cus_name || "").trim();
    const rawEmail = String(body.email || body.customer_email || body.cus_email || "").trim();
    const rawPhone = String(body.phone || body.customer_phone || body.cus_phone || "").trim();
    const contact = String(body.contact || rawPhone || rawEmail || "").trim();
    const ref = body.ref || body.referral_code || null;
    const accessToken = String(body.access_token || "").trim();

    if (!course || !name || !contact) {
      return res.status(400).json({ error: "অনুগ্রহ করে নাম, মোবাইল নাম্বার ও কোর্স সঠিকভাবে দিন।" });
    }

    const resolved = await resolveBaseAmount(course);
    if (resolved.error) return res.status(400).json({ error: resolved.error });
    const baseAmount = resolved.baseAmount;
    if (!baseAmount || baseAmount < 1) return res.status(400).json({ error: "Course unavailable" });

    // Server-side authoritative pricing (client-sent amount/price is ALWAYS ignored)
    let amount = Math.round(Number(baseAmount));
    let appliedPromo = null;
    if (promoCode) {
      const ev = await evaluatePromo(promoCode, course, amount);
      if (!ev.valid) {
        return res.status(400).json({ error: ev.message || "সঠিক কুপন কোড নয়" });
      }
      amount = Math.round(Number(ev.finalAmount));
      appliedPromo = ev.code;
    }
    if (!Number.isFinite(amount) || amount < 99 || amount > baseAmount) {
      return res.status(400).json({ error: "মূল্য যাচাইয়ে সমস্যা হয়েছে, আবার চেষ্টা করুন।" });
    }

    const cus_email = rawEmail || (contact.includes("@") ? contact : "no-email@hypervisionbd.com");
    const cus_phone = rawPhone || (contact.includes("@") ? "01000000000" : contact);
    const ourRef = "HVB-" + Date.now() + "-" + crypto.randomBytes(3).toString("hex").toUpperCase();
    const fallbackUrl = req.headers.origin || ("https://" + (req.headers.host || "hypervisionbd.com"));
    const siteUrl = (process.env.SITE_URL || fallbackUrl).replace(/\/$/, "");
    const loginEmail = await emailFromToken(accessToken);

    const shohojApiKey = process.env.SHOHOJPAY_API_KEY || "sp_live_owner_98a72b41c65d89e01f23a45b";
    const shohojApiUrl = process.env.SHOHOJPAY_API_URL || "https://shohojpay-platform.vercel.app/api/create-payment";

    const spRes = await fetch(shohojApiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "shohojpay-api-key": shohojApiKey },
      body: JSON.stringify({
        amount,
        order_id: ourRef,
        webhook_url: siteUrl + "/api/zinipay-webhook",
        redirect_url: siteUrl + "/my-courses?order=" + encodeURIComponent(ourRef),
        success_url: siteUrl + "/my-courses?order=" + encodeURIComponent(ourRef),
        cancel_url: siteUrl + "/#courses",
        customer_name: name,
        customer_email: cus_email,
        customer_phone: cus_phone,
        metadata: { our_ref: ourRef, course },
      }),
    });

    const spText = await spRes.text();
    let spData = null;
    try { spData = JSON.parse(spText); } catch (e) {
      const s = spText.indexOf("{"), end = spText.lastIndexOf("}");
      if (s !== -1 && end > s) { try { spData = JSON.parse(spText.slice(s, end + 1)); } catch (e2) {} }
    }

    const paymentUrl = extractPaymentUrl(spData);
    if (!spRes.ok || !paymentUrl) {
      console.error("ShohojPay create failed:", spRes.status, spText.slice(0, 500));
      const msg = (spData && (spData.error || spData.message)) || ("ShohojPay HTTP " + spRes.status);
      return res.status(502).json({ error: "ShohojPay পেমেন্ট শুরু করা যায়নি: " + msg });
    }

    const invoiceId = extractInvoiceId(spData, ourRef);
    let insertPayload = {
      customer_name: name,
      customer_contact: rawEmail || contact,
      course,
      amount,
      promo_code: appliedPromo,
      affiliate_ref: ref || null,
      invoice_id: invoiceId,
      our_ref: ourRef,
      status: "pending",
    };
    if (loginEmail) insertPayload.linked_email = loginEmail;
    else if (rawEmail) insertPayload.linked_email = rawEmail.toLowerCase();

    let { error: insertErr } = await supabase.from("orders").insert(insertPayload);
    if (insertErr && insertErr.code === "PGRST204") {
      delete insertPayload.promo_code;
      delete insertPayload.affiliate_ref;
      delete insertPayload.linked_email;
      const retry = await supabase.from("orders").insert(insertPayload);
      insertErr = retry.error;
    }

    if (insertErr) return res.status(500).json({ error: "Database error: " + insertErr.message });
    return res.status(200).json({ payment_url: paymentUrl, order: ourRef, invoice_id: invoiceId });
  } catch (err) {
    console.error("create-invoice error:", err);
    return res.status(500).json({ error: "Server error: " + (err && err.message ? err.message : "unknown") });
  }
};
