"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { authErrorMessage } from "@/lib/auth-errors";
import { safeNext } from "@/lib/safe-redirect";
import Link from "next/link";

function RegisterForm() {
    const { register, user, loading } = useAuth();
    const router = useRouter();
    const searchParams = useSearchParams();
    const next = safeNext(searchParams.get("next"));

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [confirmPassword, setConfirmPassword] = useState("");

    useEffect(() => {
        if (!loading && user) {
            router.replace(next);
        }
    }, [loading, user, router, next]);

    async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setErrorMessage(null);
        if (password !== confirmPassword) {
            setErrorMessage("Passwords need to match.");
            return;
        }
        setSubmitting(true);
        try { 
            await register(email, password);
        }
        catch (err) {
            setErrorMessage(authErrorMessage(err));
        }
        finally {
            setSubmitting(false);
        }
    }

    return(
        <main className="flex min-h-screen items-center justify-center bg-bg p-6 text-ink">
            <form onSubmit={handleSubmit} className="w-full max-w-sm space-y-4 rounded-xl border border-border bg-surface p-8 shadow-md">
                <h1 className="text-2xl font-bold">Create your account</h1>
                <input type="email" aria-label="Email" value={email} placeholder="Email" onChange={(e) => setEmail(e.target.value)} required className="w-full rounded-lg border border-border-strong bg-surface px-4 py-2 placeholder:text-ink-muted"/>
                <input type="password" aria-label="Password" value={password} placeholder="Password (at least 6 characters)" onChange={(e) => setPassword(e.target.value)} required className="w-full rounded-lg border border-border-strong bg-surface px-4 py-2 placeholder:text-ink-muted"/>
                <input type="password" aria-label="Confirm password" value={confirmPassword} placeholder="Confirm password" onChange={(e) => setConfirmPassword(e.target.value)} required className="w-full rounded-lg border border-border-strong bg-surface px-4 py-2 placeholder:text-ink-muted"/>
                {errorMessage && <p role="alert" className="text-sm text-danger">{errorMessage}</p>}
                <button type="submit" disabled={submitting} className="w-full rounded-lg bg-primary px-4 py-2 font-medium text-white hover:bg-primary-hover disabled:opacity-60">{submitting ? "Creating account..." : "Create account"}</button>
                <p className="text-sm text-ink-muted">{"Already have an account? "}<Link href={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-primary underline">Log in</Link></p>
                <p className="text-sm"><Link href="/" className="text-ink-muted underline">Back to BookMatch</Link></p>
            </form>
        </main>
    );
}

export default function RegisterPage() {
    return (
        <Suspense fallback={<p>Loading...</p>}>
            <RegisterForm/>
        </Suspense>
    );
}
