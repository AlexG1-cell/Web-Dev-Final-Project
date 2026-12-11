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

    const body = (await response.json()) as ApiResponse<T>;

    if (!body.ok) {
        throw new ApiClientError(body.error.code, body.error.message, response.status);
    }
    return body.data;
}


