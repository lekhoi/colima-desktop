import { useEffect, useRef, useState } from "react";
import { BundledOptions, Detection, detectSetup, setupBundled, toAppError, chooseSystemColima } from "../api";
import { Modal } from "./Modal";

type Step = "choose" | "configure" | "running" | "done" | "failed";

/** Sensible starting resources: half the CPU cores (2 to 4), 4 GB memory, 60 GB disk. */
function defaults(): BundledOptions {
  const cores = navigator.hardwareConcurrency || 4;
  return {
    cpus: Math.min(4, Math.max(2, Math.floor(cores / 2))),
    memory: 4,
    disk: 60,
    add_docker_context: true,
    add_to_shell_path: false,
  };
}

/**
 * First-run setup. Shown once, until a choice is saved:
 *  - "Use my Colima": keep using one installed with Homebrew (data in ~/.colima).
 *  - "Set up Colima for me": start the Colima built into the app; everything
 *    stays inside the app and ~/.colima-desktop.
 * `onDone` lets App refresh the instance list.
 */
export function SetupWizard({ onDone }: { onDone: () => void }) {
  const [info, setInfo] = useState<Detection>();
  const [step, setStep] = useState<Step>("choose");
  const [choice, setChoice] = useState<"system" | "bundled">();
  const [options, setOptions] = useState<BundledOptions>(defaults);
  const [lines, setLines] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [dismissed, setDismissed] = useState(false);
  const box = useRef<HTMLPreElement>(null);

  useEffect(() => {
    detectSetup().then((d) => {
      setInfo(d);
      // Pre-select: an existing Colima with VMs is probably what they use today.
      const canBundle = d.bundled.length > 0 && d.apple_silicon;
      setChoice(d.system_colima && (d.system_colima_has_data || !canBundle) ? "system" : canBundle ? "bundled" : undefined);
    });
  }, []);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);

  if (!info || info.mode || dismissed) return null;

  const canBundle = info.bundled.length > 0 && info.apple_silicon;
  const versions = info.bundled.map(([name, v]) => `${name} ${v}`).join(", ");
  const dataDir = info.data_dir.replace(/^\/Users\/[^/]+/, "~");

  const finishSystem = async () => {
    try {
      await chooseSystemColima();
      setDismissed(true);
      onDone();
    } catch (e) {
      setError(toAppError(e).message);
    }
  };

  const start = async () => {
    setStep("running");
    setLines([]);
    setError(undefined);
    try {
      await setupBundled(options, (line) => setLines((l) => [...l, line]));
      setStep("done");
      onDone();
    } catch (e) {
      setError(toAppError(e).message);
      setStep("failed");
    }
  };

  // --- Nothing we can run on this Mac -------------------------------------------
  if (!canBundle && !info.system_colima) {
    return (
      <Modal
        title="Colima Desktop can't run Docker on this Mac yet"
        actions={<button className="button" onClick={() => setDismissed(true)}>Continue anyway</button>}
      >
        {!info.apple_silicon ? (
          <p>
            This Mac has an Intel processor ({info.arch}). The Colima built into Colima Desktop needs Apple Silicon
            (M1 or later). You can still install Colima yourself with Homebrew and restart the app:
          </p>
        ) : (
          <p>This copy of Colima Desktop doesn't include Colima. Install it with Homebrew, then restart the app:</p>
        )}
        <pre className="code">brew install colima docker{"\n"}colima start</pre>
      </Modal>
    );
  }

  // --- Step 1: choose --------------------------------------------------------------
  if (step === "choose") {
    return (
      <Modal
        title="Welcome to Colima Desktop"
        wide
        actions={
          <button
            className="button primary"
            disabled={!choice}
            onClick={() => (choice === "system" ? finishSystem() : setStep("configure"))}
          >
            {choice === "system" ? "Use my Colima" : "Next"}
          </button>
        }
      >
        <p>Colima Desktop runs Docker in a small Linux virtual machine using Colima. Which Colima should it use?</p>
        <div className="choice-list">
          {info.system_colima && (
            <label className={choice === "system" ? "choice selected" : "choice"}>
              <input type="radio" checked={choice === "system"} onChange={() => setChoice("system")} />
              <div>
                <strong>Use my existing Colima</strong>
                <div className="muted small">
                  Found at <span className="mono">{info.system_colima}</span>. Your VMs and settings in{" "}
                  <span className="mono">~/.colima</span> stay exactly as they are.
                </div>
              </div>
            </label>
          )}
          {canBundle && (
            <label className={choice === "bundled" ? "choice selected" : "choice"}>
              <input type="radio" checked={choice === "bundled"} onChange={() => setChoice("bundled")} />
              <div>
                <strong>Set up Colima for me</strong>
                <div className="muted small">
                  Uses the Colima built into this app ({versions}). Nothing is installed on your Mac: no admin
                  password, no system changes. Its files live in <span className="mono">{dataDir}</span>, and{" "}
                  <em>Settings → Remove everything</em> deletes them all.
                  {info.system_colima && " Your own Colima is left alone; both can be installed side by side."}
                </div>
              </div>
            </label>
          )}
        </div>
        {info.other_engines.length > 0 && (
          <div className="notice small">
            Also found: {info.other_engines.map((e) => e.name).join(", ")}. That's fine: Colima Desktop uses its own
            Docker socket and doesn't change their settings. (Running both at once uses more memory.)
          </div>
        )}
        {error && <p className="error-text">{error}</p>}
      </Modal>
    );
  }

  // --- Step 2: resources and opt-ins -------------------------------------------------
  if (step === "configure") {
    const num = (key: "cpus" | "memory" | "disk", min: number, max: number, unit: string) => (
      <label className="inline-field">
        <input
          className="search number"
          type="number"
          min={min}
          max={max}
          value={options[key]}
          onChange={(e) => setOptions({ ...options, [key]: Math.max(min, Math.min(max, Number(e.target.value) || min)) })}
        />
        <span className="muted">{unit}</span>
      </label>
    );
    const cores = navigator.hardwareConcurrency || 8;
    return (
      <Modal
        title="Set up Colima"
        wide
        actions={
          <>
            <button className="button" onClick={() => setStep("choose")}>Back</button>
            <button className="button primary" onClick={start}>Set up and start</button>
          </>
        }
      >
        <p>How much of this Mac the Colima VM may use. You can change this later.</p>
        <dl className="facts form">
          <dt>CPUs</dt><dd>{num("cpus", 1, cores, `of ${cores}`)}</dd>
          <dt>Memory</dt><dd>{num("memory", 1, 64, "GB")}</dd>
          <dt>Disk</dt><dd>{num("disk", 10, 500, "GB, grows as needed")}</dd>
        </dl>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={options.add_docker_context || options.add_to_shell_path}
            disabled={options.add_to_shell_path}
            onChange={(e) => setOptions({ ...options, add_docker_context: e.target.checked })}
          />
          <span>
            Add a <span className="mono">colima-desktop</span> Docker context
            <div className="muted small">
              Lets the docker command, VS Code and other tools reach this engine. It's added to{" "}
              <span className="mono">~/.docker</span> but not switched on, so your current setup keeps working.
            </div>
          </span>
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={options.add_to_shell_path}
            onChange={(e) => setOptions({ ...options, add_to_shell_path: e.target.checked })}
          />
          <span>
            Add the <span className="mono">docker</span> command to Terminal
            <div className="muted small">
              Adds three marked lines to <span className="mono">~/.zprofile</span>. If you already have a docker
              command, yours keeps priority.
            </div>
          </span>
        </label>
      </Modal>
    );
  }

  // --- Step 3: running / done / failed -------------------------------------------
  return (
    <Modal
      title={step === "done" ? "Colima is running" : step === "failed" ? "Setup didn't finish" : "Setting up Colima…"}
      wide
      actions={
        step === "done" ? (
          <button className="button primary" onClick={() => setDismissed(true)}>Start using Colima Desktop</button>
        ) : step === "failed" ? (
          <>
            <button className="button" onClick={() => setDismissed(true)}>Close</button>
            <button className="button primary" onClick={() => setStep("configure")}>Try again</button>
          </>
        ) : (
          <span className="muted small">The first start downloads a small Linux image and takes a few minutes.</span>
        )
      }
    >
      {step === "done" && (
        <p>
          Docker is ready.
          {(options.add_docker_context || options.add_to_shell_path) && (
            <> In a terminal, try <span className="mono">docker --context colima-desktop ps</span>.</>
          )}
        </p>
      )}
      {error && <p className="error-text">{error}</p>}
      <pre className="log-box short" ref={box}>{lines.join("\n") || "Starting…"}</pre>
    </Modal>
  );
}
