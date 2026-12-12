import SignedOutPanel from "./signed-out-panel";
import StatePanel from "./state-panel";

// Picks the right panel for a failed account request. A server fault must never look
// like an empty library, and an expired session (already retried once) means signed out.
export default function AccountErrorPanel({
  error,
  onRetry,
}: {
  error: { code: string; message: string };
  onRetry: () => void;
}) {
  if (error.code === "unauthorized") return <SignedOutPanel />;

  const isServerProblem = error.code === "config-error" || error.code === "internal-error";

  return (
    <StatePanel
      title={isServerProblem ? "Something went wrong on our side" : "That didn't work"}
      message={
        isServerProblem ? "Your saved books are safe. Please try again in a few minutes." : error.message
      }
    >
      <button
        type="button"
        onClick={onRetry}
        className="rounded-lg border border-border-strong bg-surface px-6 py-3 text-sm font-medium hover:bg-surface-muted"
      >
        Try again
      </button>
    </StatePanel>
  );
}
