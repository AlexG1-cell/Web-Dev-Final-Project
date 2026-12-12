export function safeNext(value: string | null): string {
    if(!value) {
        return "/";
    }
    if(!value.startsWith("/")) {
        return "/";
    }
    if (value.startsWith("//")) {
        return "/";
    }
    if (value.startsWith("/\\")) {
        return "/";
    }
    return value;    
};