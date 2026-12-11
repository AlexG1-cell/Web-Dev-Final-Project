"use client";

import { useState} from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { authErrorMessage } from "@/lib/auth-errors";
import Link from "next/link";

export default function RegisterPage() {
    const { register } = useAuth();
    const router = useRouter();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [confirmPassword, setConfirmPassword] = useState("");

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
            <input type="password" value={confirmPassword} placeholder="Confirm password" onChange={(e) => setConfirmPassword(e.target.value)} required/>
            {errorMessage && <p>{errorMessage}</p>}
            <button type="submit" disabled={submitting}>{submitting ? "Creating account..." : "Create account"}</button>
            <p>{"Already have an account? "}<Link href="/login">Login</Link></p>
        </form>
    );
}
