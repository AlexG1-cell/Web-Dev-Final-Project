import { type ApiErrorCode, type ApiResponse} from "@/types/book";
import { auth } from "@/lib/firebase-client";

export class ApiClientError extends Error {
    readonly code: ApiErrorCode;
    readonly status: number;

    constructor(code: ApiErrorCode, message: string, status: number) {
        super(message);
        this.name = "ApiClientError";
        this.code = code;
        this.status = status;
    }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
    const user = auth.currentUser;
    if (!user) {
        throw new ApiClientError("unauthorized", "You need to sign in.", 401);
    }

    const send = async(forceRefresh: boolean) => {
        const token = await user.getIdToken(forceRefresh);
        return fetch(path, {
            ...options,
            headers: {
                ...options.headers,
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
            }
        });
    }

    let response = await send(false);
    if (response.status === 401) {
        response = await send(true);
    }

    // A crashed server can answer with an empty or non-JSON body, which would make
    // response.json() throw a confusing error. Turn that into a clear one instead.
    let body: ApiResponse<T>;
    try {
        body = (await response.json()) as ApiResponse<T>;
    } catch {
        throw new ApiClientError(
            "internal-error",
            "The server had a problem. Please try again later.",
            response.status
        );
    }

    if (!body.ok) {
        throw new ApiClientError(body.error.code, body.error.message, response.status);
    }
    return body.data;
}


