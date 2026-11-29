// App-wide feedback: toasts (little messages in the corner) and confirmation
// dialogs. Wrap the app in <FeedbackProvider>, then in any component:
//   const { toast, confirm } = useFeedback();
//   toast("Container stopped");                 // success
//   toast("Couldn't stop", "error");
//   confirm({ title, body, confirmLabel, danger: true, onConfirm: () => ... });

import { createContext, ReactNode, useCallback, useContext, useState } from "react";
import { ConfirmDialog, ConfirmOptions } from "./ConfirmDialog";

type Tone = "success" | "error";
interface Toast {
  id: number;
  message: string;
  tone: Tone;
}

interface Feedback {
  toast: (message: string, tone?: Tone) => void;
  confirm: (options: ConfirmOptions) => void;
}

const FeedbackContext = createContext<Feedback | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirming, setConfirming] = useState<ConfirmOptions | null>(null);

  const toast = useCallback((message: string, tone: Tone = "success") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    // Errors stay longer so there's time to read them.
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 8000 : 4000);
  }, []);

  return (
    <FeedbackContext.Provider value={{ toast, confirm: setConfirming }}>
      {children}
      {confirming && <ConfirmDialog {...confirming} onClose={() => setConfirming(null)} />}
      <div className="toasts">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast toast-${t.tone}`}
            onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}
          >
            {t.message}
          </div>
        ))}
      </div>
    </FeedbackContext.Provider>
  );
}

export function useFeedback(): Feedback {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error("useFeedback must be used inside <FeedbackProvider>");
  return ctx;
}
