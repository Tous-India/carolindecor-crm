"use client";

import { useState } from "react";
import Link from "next/link";
import { RequiredMark } from "@/components/RequiredMark";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);

    const res = await fetch("/api/auth/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await res.json().catch(() => ({}));

    setSubmitting(false);
    setMessage(data.message ?? "If an account with that email exists, we've sent a reset link.");
  }

  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm rounded-brand border border-ink/5 bg-white p-8 shadow-sm">
        <div className="mb-6 text-center">
          <h1 className="font-heading text-xl font-semibold text-ink">Forgot password</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Enter your email and we&apos;ll send you a reset link.
          </p>
        </div>

        {message ? (
          <p className="rounded-brand bg-mint px-3 py-2 text-sm text-ink">{message}</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-ink">
                Email
                <RequiredMark />
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 block w-full rounded-brand border border-ink/10 px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-brand gradient-primary px-4 py-2 text-sm font-medium text-white shadow-sm"
            >
              {submitting ? "Sending..." : "Send reset link"}
            </button>
          </form>
        )}

        <p className="mt-4 text-center text-sm text-ink-secondary">
          <Link href="/login" className="font-medium text-primary hover:text-primary/80">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
