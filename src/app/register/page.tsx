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
        <form onSubmit={handleSubmit}>
            <input type="email" value={email} placeholder="Email" onChange={(e) => setEmail(e.target.value)} required/>
            <input type="password" value={password} placeholder="Password" onChange={(e) => setPassword(e.target.value)} required/>
            <input type="password" value={confirmPassword} placeholder="Confirm password" onChange={(e) => setConfirmPassword(e.target.value)} required/>
            {errorMessage && <p>{errorMessage}</p>}
            <button type="submit" disabled={submitting}>{submitting ? "Creating account..." : "Create account"}</button>
            <p>{"Already have an account? "}<Link href={`/login?next=${encodeURIComponent(next)}`}>Login</Link></p>
        </form>
    );
}

export default function RegisterPage() {
    return (
        <Suspense fallback={<p>Loading...</p>}>
            <RegisterForm/>
        </Suspense>
    );
}
