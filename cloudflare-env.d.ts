declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    SESSION_SECRET?: string;
    OTP_PEPPER?: string;
    PARTNER_KEY_PEPPER?: string;
    ADMIN_API_KEY?: string;
    RESEND_API_KEY?: string;
    RESEND_FROM?: string;
    RAZORPAY_KEY_ID?: string;
    RAZORPAY_KEY_SECRET?: string;
    RAZORPAY_WEBHOOK_SECRET?: string;
    TICKET_SIGNING_SECRET?: string;
  }
}
