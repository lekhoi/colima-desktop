import { useEffect, useRef, useState } from "react";
import {
  Detection,
  detectSetup,
  quitApp,
  RemovalReport,
  removeEverything,
  setOption,
  SettingOption,
  toAppError,
} from "../api";
import { useFeedback } from "../components/Feedback";
import { Modal } from "../components/Modal";
import { Page } from "../components/Page";

/**
 * Which Colima the app uses, the opt-ins that reach outside the app's own
 * folder (each can be switched off again), and "Remove everything".
 */
export function SettingsView() {
  const [info, setInfo] = useState<Detection>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState<SettingOption>();
  const [removing, setRemoving] = useState<{ lines: string[]; report?: RemovalReport; error?: string }>();
  const { confirm, toast } = useFeedback();
  const box = useRef<HTMLPreElement>(null);

  const load = () => detectSetup().then(setInfo, (e) => setError(toAppError(e).message));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [removing]);

  const toggle = async (what: SettingOption, enabled: boolean) => {
    setSaving(what);
    try {
      const settings = await setOption(what, enabled);
      setInfo((i) => i && { ...i, settings });
    } catch (e) {
      toast(toAppError(e).message, "error");
    } finally {
      setSaving(undefined);
    }
  };

  const runRemoval = async () => {
    setRemoving({ lines: [] });
    try {
      const report = await removeEverything((line) => setRemoving((r) => r && { ...r, lines: [...r.lines, line] }));
      setRemoving((r) => r && { ...r, report });
    } catch (e) {
      setRemoving((r) => r && { ...r, error: toAppError(e).message });
    }
  };

  const bundled = info?.mode === "bundled";
  const home = (p: string) => p.replace(/^\/Users\/[^/]+/, "~");

  const askRemove = () =>
    info &&
    confirm({
      title: "Remove everything Colima Desktop added?",
      danger: true,
      confirmLabel: "Remove everything",
      body: (
        <>
          <p>This will:</p>
          <ul>
            {bundled && (
              <li>
                <strong>Delete the built-in Colima VM and every container, image and volume in it.</strong>
              </li>
            )}
            {info.settings.docker_contexts.map((c) => (
              <li key={c}>Remove the <span className="mono">{c}</span> Docker context</li>
            ))}
            {info.settings.shell_path && <li>Remove the docker lines from <span className="mono">~/.zprofile</span></li>}
            <li>Delete <span className="mono">{home(info.data_dir)}</span> and the app's caches</li>
          </ul>
          {info.mode === "system" && (
            <p>Your own Colima and its VMs in <span className="mono">~/.colima</span> are not touched.</p>
          )}
          <p>The app quits afterwards. Then drag it from Applications to the Trash.</p>
        </>
      ),
      onConfirm: runRemoval,
    });

  const option = (what: SettingOption, checked: boolean, label: string, hint: string) => (
    <label className="checkbox">
      <input type="checkbox" checked={checked} disabled={saving === what} onChange={(e) => toggle(what, e.target.checked)} />
      <span>
        {label}
        <div className="muted small">{hint}</div>
      </span>
    </label>
  );

  return (
    <Page title="Settings" loading={!info && !error} error={error ? { kind: "other", message: error } : undefined} ready={!!info}>
      {info && (
        <div className="cards single">
          <section className="card">
            <div className="card-title"><span className="strong">Colima</span></div>
            {bundled ? (
              <p>
                Using the Colima built into this app ({info.bundled.map(([n, v]) => `${n} ${v}`).join(", ")}). Its
                files are in <span className="mono">{home(info.data_dir)}</span>.
              </p>
            ) : info.mode === "system" ? (
              <p>Using your own Colima at <span className="mono">{info.system_colima ?? "(not found)"}</span>.</p>
            ) : (
              <p>Not set up yet.</p>
            )}
            {bundled && (
              <>
                {option(
                  "docker_context",
                  info.settings.docker_contexts.includes("colima-desktop"),
                  "Add a colima-desktop Docker context",
                  "So the docker command, VS Code and other tools can reach this engine. Added to ~/.docker, not switched on.",
                )}
                {option(
                  "shell_path",
                  info.settings.shell_path,
                  "Add the docker command to Terminal",
                  "Three marked lines in ~/.zprofile. An existing docker command keeps priority. Opens in new Terminal windows.",
                )}
                {option(
                  "keep_running_on_quit",
                  info.settings.keep_running_on_quit,
                  "Keep Docker running after I quit Colima Desktop",
                  "Off: quitting the app stops the Colima VM, so nothing keeps running in the background.",
                )}
              </>
            )}
          </section>

          <section className="card danger-zone">
            <div className="card-title"><span className="strong">Remove everything</span></div>
            <p className="muted">
              Undo everything Colima Desktop did on this Mac, so you can uninstall it without leftovers.
            </p>
            <button className="button danger" onClick={askRemove}>Remove everything…</button>
          </section>
        </div>
      )}

      {removing && (
        <Modal
          title={removing.report ? "Everything is removed" : removing.error ? "Couldn't remove everything" : "Removing…"}
          wide
          actions={
            removing.report ? (
              <button className="button primary" onClick={quitApp}>Quit Colima Desktop</button>
            ) : removing.error ? (
              <button className="button" onClick={() => { setRemoving(undefined); load(); }}>Close</button>
            ) : (
              <span className="muted small">Working…</span>
            )
          }
        >
          {removing.report && <p>Colima Desktop left nothing behind. After quitting, drag the app to the Trash.</p>}
          {removing.error && <p className="error-text">{removing.error}</p>}
          <pre className="log-box short" ref={box}>{removing.lines.join("\n") || "Starting…"}</pre>
        </Modal>
      )}
    </Page>
  );
}
