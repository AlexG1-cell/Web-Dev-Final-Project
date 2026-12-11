"use client";

import { type ReactNode, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";

export function RequireAuth({children}: {children: ReactNode}) {
    const { user, loading } = useAuth();
    const router = useRouter();
    const pathname = usePathname();
    
    useEffect(() => {
        if (!loading && !user) {
            router.replace(`/login?next=${encodeURIComponent(pathname)}`);
        }
    }, [loading, user, router, pathname]);

    if (loading || !user) {
        return <p>Loading...</p>;
    }
    return <>{children}</>;
        
}