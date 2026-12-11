"use client";

import { useState} from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { authErrorMessage } from "@/lib/auth-errors";
import Link from "next/link";

export default function LoginPage() {
    const { login } = useAuth();
    const router = useRouter();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setErrorMessage(null);
        setSubmitting(true);
        try { 
            await login(email, password);
            router.push("/");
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
            {errorMessage && <p>{errorMessage}</p>}
            <button type="submit" disabled={submitting}>{submitting ? "Logging in..." : "Log in"}</button>
            <p>{"Don't have an account? "}<Link href="/register">Register</Link></p>
        </form>
    );
}
