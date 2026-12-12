import { FirebaseError } from "firebase/app";

export function authErrorMessage(error: unknown): string {
    if (error instanceof FirebaseError) {
        switch(error.code) {
            case "auth/invalid-credential":
                return "Email or password is incorrect.";
            case "auth/invalid-email":
                return "That email address isn't valid.";
            case "auth/email-already-in-use":
                return "An account with that email already exists.";
            case "auth/weak-password":
                return "Password must be at least 6 characters.";
            case "auth/too-many-requests":
                return "Too many attempts. Try again in a few minutes.";
            case "auth/network-request-failed":
                return "Can't reach the server. Check your connection.";
            case "auth/operation-not-allowed":
                return "Email sign-in isn't enabled for this project.";
        }
    }
    return "Something went wrong. Please try again.";
}