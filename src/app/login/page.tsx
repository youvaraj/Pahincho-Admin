"use client";

import { signInWithPopup } from "firebase/auth";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BASE_PATH } from "@/lib/basePath";
import { clientAuth, googleProvider } from "@/lib/firebaseClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/Card";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSignIn() {
    setError(null);
    setLoading(true);
    try {
      const result = await signInWithPopup(clientAuth, googleProvider);
      const idToken = await result.user.getIdToken();

      const res = await fetch(`${BASE_PATH}/api/auth/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Sign-in failed");
      }

      router.replace("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-sm p-8 text-center">
        <div className="mx-auto mb-4 flex size-10 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">
          P
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-ink-primary">Pahincho Admin</h1>
        <p className="mt-1 mb-6 text-sm text-ink-secondary">
          Sign in with an authorized admin account.
        </p>
        <Button
          onClick={handleSignIn}
          disabled={loading}
          className="w-full"
          size="lg"
        >
          {loading ? "Signing in…" : "Sign in with Google"}
        </Button>
        {error && <p className="mt-4 text-sm text-critical">{error}</p>}
      </Card>
    </div>
  );
}
