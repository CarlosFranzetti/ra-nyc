import { AlertCircle, RefreshCw } from "lucide-react";

interface ErrorStateProps {
  onRetry: () => void;
  /** The API's own message, e.g. "Resident Advisor responded with 403". */
  detail?: string;
  retrying?: boolean;
  /** The night that could not be loaded, as the person reads it ("Tue, Dec 1"). */
  day?: string;
  /** The browser says there is no network; the wording changes, the retry stays. */
  offline?: boolean;
}

export function ErrorState({ onRetry, detail, retrying, day, offline }: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
      <div className="w-16 h-16 rounded-full bg-destructive/10 ring-1 ring-destructive/40 shadow-[0_0_24px_hsl(var(--destructive)/.25)] flex items-center justify-center mb-4">
        <AlertCircle className="w-8 h-8 text-destructive" />
      </div>
      <h3 className="text-lg font-semibold text-foreground">
        {offline ? "You're offline" : "Failed to load events"}
      </h3>
      <p className="text-sm text-muted-foreground mt-1 max-w-xs mb-1">
        {day
          ? offline
            ? `${day} isn't saved on this phone. It will load when you're back online.`
            : `We couldn't load ${day} right now.`
          : "We couldn't fetch events right now."}
      </p>
      {/* Show the real reason — hiding it makes production failures
          undiagnosable from the UI. */}
      {detail && !offline && (
        <p className="text-xs text-muted-foreground/70 mb-4 max-w-xs">{detail}</p>
      )}
      <button
        onClick={onRetry}
        disabled={retrying}
        className="inline-flex min-h-[44px] items-center gap-2 text-sm border border-primary/60 text-primary px-5 glow-primary-sm rounded-md py-1.5 bg-card hover:bg-accent active:bg-accent disabled:opacity-50 transition-smooth"
      >
        <RefreshCw className={retrying ? "w-4 h-4 animate-spin" : "w-4 h-4"} />
        {retrying ? "Retrying…" : "Retry"}
      </button>
    </div>
  );
}
