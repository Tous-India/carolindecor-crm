"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { RequiredMark } from "@/components/RequiredMark";
import { BrandLockup } from "@/components/nav/BrandLockup";
import { TWO_FACTOR_INVALID, TWO_FACTOR_REQUIRED } from "@/lib/authErrors";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") || "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // Set once the password is confirmed correct but the account needs a code.
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function attempt(token?: string) {
    setError(null);
    setLoading(true);

    const res = await signIn("credentials", {
      email,
      password,
      ...(token ? { token } : {}),
      redirect: false,
    });

    setLoading(false);

    if (res?.error === TWO_FACTOR_REQUIRED) {
      setNeedsCode(true);
      return;
    }
    if (res?.error === TWO_FACTOR_INVALID) {
      setNeedsCode(true);
      setError("That code isn't valid. Try again, or use a backup code.");
      return;
    }
    if (res?.error) {
      setError("Invalid email or password.");
      return;
    }

    router.push(callbackUrl);
    router.refresh();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void attempt(needsCode ? code.trim() : undefined);
  }

  function backToPassword() {
    setNeedsCode(false);
    setCode("");
    setError(null);
  }

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* Light, not near-black. The complete logo is dark type on a
          transparent ground, so on a dark panel the wordmark disappears and
          only the mark survives — which is why this was showing the icon in a
          white box. A light panel lets the real logo sit on it unmodified,
          and the page still splits because the form side is pure white. */}
      <div className="relative flex shrink-0 items-center justify-center overflow-hidden border-ink/10 bg-[#F1EFEB] px-6 py-10 md:h-screen md:w-[58%] md:border-r md:px-16 md:py-0">
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0 hidden h-full w-full md:block"
          viewBox="0 0 800 1000"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
        >
          <circle cx="700" cy="220" r="260" stroke="#171717" strokeOpacity="0.06" strokeWidth="1" />
          <circle cx="60" cy="820" r="300" stroke="#171717" strokeOpacity="0.05" strokeWidth="1" />
        </svg>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: "easeOut" }}
          className="relative max-w-md text-center md:text-left"
        >
          {/* The lockup sets the name as text, so unlike the old bitmap
              wordmark it IS the heading — hence h1 rather than a decorative
              image plus a hidden duplicate heading beside it. */}
          <h1 className="mb-8 flex justify-center md:justify-start">
            <BrandLockup markSize="h-14 w-14 md:h-16 md:w-16" textSize="text-3xl md:text-4xl" />
          </h1>
          <p className="text-base text-ink-secondary md:text-lg">
            Manage enquiries, projects, and client service.
          </p>
        </motion.div>
      </div>

      {/* White, so the two halves actually read as two halves — with both
          on --background the divider was doing all the work. */}
      <div className="flex flex-1 items-center justify-center bg-white px-4 py-10 md:h-screen md:py-0">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: "easeOut", delay: 0.1 }}
          className="w-full max-w-[400px]"
        >
          <h2 className="font-heading text-[28px] font-semibold text-ink">
            {needsCode ? "Two-factor authentication" : "Sign in to your account"}
          </h2>
          {needsCode && (
            <p className="mt-2 text-sm text-ink-secondary">
              Enter the 6-digit code from your authenticator app for{" "}
              <span className="font-medium text-ink">{email}</span>.
            </p>
          )}

          <form onSubmit={handleSubmit} className="mt-8 space-y-4">
            {needsCode ? (
              <>
                <div>
                  <label htmlFor="code" className="block text-sm font-medium text-ink">
                    Authentication code
                    <RequiredMark />
                  </label>
                  <input
                    id="code"
                    autoFocus
                    autoComplete="one-time-code"
                    inputMode="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="mt-1 block w-full rounded-brand border border-ink/10 px-4 py-2.5 font-mono text-sm tracking-[0.2em] shadow-sm transition-shadow focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
                  />
                  <p className="mt-1.5 text-xs text-ink-secondary">
                    Lost your device? Enter one of your backup codes instead.
                  </p>
                </div>
              </>
            ) : (
              <>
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
                    className="mt-1 block w-full rounded-brand border border-ink/10 px-4 py-2.5 text-sm shadow-sm transition-shadow focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="password" className="block text-sm font-medium text-ink">
                      Password
                      <RequiredMark />
                    </label>
                    <Link
                      href="/forgot-password"
                      className="text-sm font-medium text-primary hover:text-primary/80"
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <div className="relative mt-1">
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="block w-full rounded-brand border border-ink/10 px-4 py-2.5 pr-10 text-sm shadow-sm transition-shadow focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-ink-secondary hover:text-ink"
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </>
            )}
            {error && <p className="text-sm text-danger">{error}</p>}
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-brand gradient-primary px-4 py-2.5 text-sm font-medium text-white shadow-sm"
            >
              {loading ? "Signing in..." : needsCode ? "Verify" : "Sign in"}
            </button>
            {needsCode && (
              <button
                type="button"
                onClick={backToPassword}
                className="flex w-full items-center justify-center gap-1.5 text-sm font-medium text-ink-secondary hover:text-ink"
              >
                <ArrowLeft size={14} />
                Back
              </button>
            )}
          </form>
        </motion.div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
