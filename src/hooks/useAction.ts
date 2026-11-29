import { useCallback, useState } from "react";
import { toAppError } from "../api";
import { useFeedback } from "../components/Feedback";

/**
 * Runs an action (stop a container, remove an image, ...) and handles the
 * boring parts (resolves to true if it succeeded): remembers what's running so buttons can be disabled, shows a
 * success or error toast, then calls `onDone` (usually a list refresh).
 *
 *   const { run, busy } = useAction(refresh);
 *   run(`stop:${id}`, () => containerAction(profile, id, "stop"), "Stopped web");
 *   <button disabled={busy(`stop:${id}`)}>
 */
export function useAction(onDone?: () => void) {
  const { toast } = useFeedback();
  const [running, setRunning] = useState<Set<string>>(new Set());

  const run = useCallback(
    async <T,>(key: string, action: () => Promise<T>, success: string | ((result: T) => string)): Promise<boolean> => {
      setRunning((s) => new Set(s).add(key));
      try {
        const result = await action();
        toast(typeof success === "function" ? success(result) : success);
        return true;
      } catch (e) {
        toast(toAppError(e).message, "error");
        return false;
      } finally {
        setRunning((s) => {
          const next = new Set(s);
          next.delete(key);
          return next;
        });
        onDone?.();
      }
    },
    [toast, onDone],
  );

  /** Is an action with this key (or, with no key, any action) running? */
  const busy = useCallback((key?: string) => (key ? running.has(key) : running.size > 0), [running]);
  return { run, busy };
}
