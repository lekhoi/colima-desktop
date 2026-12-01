import { useEffect, useRef, useState } from "react";
import {
  BundledOptions,
  cancelSetup,
  chooseSystemColima,
  Detection,
  detectSetup,
  quitApp,
  setupBundled,
  toAppError,
} from "../api";
import { DockerScopePicker, tildePath } from "./DockerScopePicker";
import { Modal } from "./Modal";

type Step = "choose" | "configure" | "running" | "done" | "failed";

/** Sensible starting resources: half the CPU cores (2 to 4), 4 GB memory, 60 GB disk. */
function defaults(): BundledOptions {
  const cores = navigator.hardwareConcurrency || 4;
  return {
    cpus: Math.min(4, Math.max(2, Math.floor(cores / 2))),
    memory: 4,
    disk: 60,
    docker_scope: "project_folders",
    add_to_shell_path: false,
    mounts: [],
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
  const [extraFolders, setExtraFolders] = useState<string[]>([]);
  const [newFolder, setNewFolder] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const box = useRef<HTMLPreElement>(null);
  const cancelRequested = useRef(false);

  useEffect(() => {
    detectSetup().then((d) => {
      setInfo(d);
      // Share the usual project folders by default, never the whole home folder.
      // With none on this Mac, offer to create ~/Projects (ticked by default;
      // setup_bundled creates it).
      const mounts = d.folder_suggestions.length > 0 ? d.folder_suggestions : [`${d.home}/Projects`];
      // Without a docker command of their own, they need ours for any of this.
      setOptions((o) => ({ ...o, mounts, add_to_shell_path: !d.docker_command }));
      // Pre-select: an existing Colima with VMs is probably what they use today.
      const canBundle = d.bundled.length > 0;
      setChoice(d.system_colima && (d.system_colima_has_data || !canBundle) ? "system" : canBundle ? "bundled" : undefined);
    });
  }, []);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);

  if (!info || info.mode || dismissed) return null;

  const canBundle = info.bundled.length > 0;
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
      if (cancelRequested.current) {
        // Cancelled: back to the settings, nothing to report.
        setStep("configure");
      } else {
        setError(toAppError(e).message);
        setStep("failed");
      }
    } finally {
      cancelRequested.current = false;
      setCancelling(false);
    }
  };

  const cancel = async () => {
    cancelRequested.current = true;
    setCancelling(true);
    await cancelSetup().catch(() => undefined);
  };

  // --- Nothing we can run on this Mac -------------------------------------------
  if (!canBundle && !info.system_colima) {
    return (
      <Modal
        title="Colima Desktop can't run Docker on this Mac yet"
        actions={
          <>
            <button className="button quit" onClick={quitApp}>Quit</button>
            <button className="button" onClick={() => setDismissed(true)}>Continue anyway</button>
          </>
        }
      >
        <p>This copy of Colima Desktop doesn't include Colima. Install it with Homebrew, then restart the app:</p>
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
          <>
            <button className="button quit" onClick={quitApp}>Quit</button>
            <button
              className="button primary"
              disabled={!choice}
              onClick={() => (choice === "system" ? finishSystem() : setStep("configure"))}
            >
              {choice === "system" ? "Use my Colima" : "Next"}
            </button>
          </>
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
    const home = info.home;
    const wholeHome = options.mounts.includes(home);
    const folders = [...info.folder_suggestions, ...extraFolders];
    // No usual project folder exists: offer to create ~/Projects instead.
    const projectsDir = `${home}/Projects`;
    const offerCreate = info.folder_suggestions.length === 0;
    const pretty = (f: string) => tildePath(f, home);
    const setMounts = (mounts: string[]) => setOptions({ ...options, mounts });
    const toggleFolder = (f: string, on: boolean) =>
      setMounts(on ? [...options.mounts.filter((m) => m !== f), f] : options.mounts.filter((m) => m !== f));
    const addFolder = () => {
      let f = newFolder.trim();
      if (f === "~" || f.startsWith("~/")) f = home + f.slice(1);
      f = f.replace(/\/+$/, "");
      if (!f.startsWith("/")) return;
      if (!folders.includes(f) && !(offerCreate && f === projectsDir)) setExtraFolders([...extraFolders, f]);
      if (!options.mounts.includes(f)) setMounts([...options.mounts, f]);
      setNewFolder("");
    };
    return (
      <Modal
        title="Set up Colima"
        wide
        actions={
          <>
            <button className="button quit" onClick={quitApp}>Quit</button>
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
        <div className="section-label"><strong>Folders containers can use</strong></div>
        <div className="muted small">
          For <span className="mono">docker run -v</span> and Compose bind mounts. Other folders on your Mac stay
          invisible to containers.
        </div>
        {offerCreate && (
          <label className="checkbox">
            <input
              type="checkbox"
              checked={wholeHome || options.mounts.includes(projectsDir)}
              disabled={wholeHome}
              onChange={(e) => toggleFolder(projectsDir, e.target.checked)}
            />
            <span>
              Create <span className="mono">~/Projects</span> for your projects and share it
              <div className="muted small">
                A folder for code you use with Docker. Remove everything leaves it alone, because it holds your files.
              </div>
            </span>
          </label>
        )}
        {folders.map((f) => (
          <label className="checkbox" key={f}>
            <input
              type="checkbox"
              checked={wholeHome || options.mounts.includes(f)}
              disabled={wholeHome}
              onChange={(e) => toggleFolder(f, e.target.checked)}
            />
            <span className="mono">{pretty(f)}</span>
          </label>
        ))}
        <label className="checkbox">
          <input type="checkbox" checked={wholeHome} onChange={(e) => setMounts(e.target.checked ? [home] : [])} />
          <span>
            My whole home folder (<span className="mono">~</span>)
            <div className="muted small">
              macOS will then ask for permission when containers reach Desktop, Documents or Downloads.
            </div>
          </span>
        </label>
        {!wholeHome && (
          <div className="inline-field add-folder">
            <input
              className="search"
              placeholder="Add a folder, e.g. ~/work"
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addFolder()}
            />
            <button className="button small" onClick={addFolder}>Add</button>
          </div>
        )}
        {options.mounts.length === 0 && (
          <div className="muted small">No folders shared. Containers can still use volumes.</div>
        )}
        <div className="section-label"><strong>Docker command</strong></div>
        <div className="muted small">
          When should docker use Colima Desktop? A <span className="mono">colima-desktop</span> Docker context is
          added to <span className="mono">~/.docker</span> either way, so VS Code and other tools can reach it.
        </div>
        <DockerScopePicker
          value={options.docker_scope}
          onChange={(docker_scope) => setOptions({ ...options, docker_scope })}
          folders={(wholeHome ? [home] : options.mounts).map(pretty)}
        />
        <label className="checkbox">
          <input
            type="checkbox"
            checked={options.add_to_shell_path}
            onChange={(e) => setOptions({ ...options, add_to_shell_path: e.target.checked })}
          />
          <span>
            Add the <span className="mono">docker</span> command to Terminal
            <div className="muted small">
              {info.docker_command ? (
                <>You already have one (<span className="mono">{info.docker_command}</span>), and it keeps priority.</>
              ) : (
                <>You don't have one yet. Adds a marked line to <span className="mono">~/.zprofile</span>.</>
              )}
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
            <button className="button quit" onClick={quitApp}>Quit</button>
            <button className="button" onClick={() => setDismissed(true)} title="Continue without setting up Colima">
              Close
            </button>
            <button className="button primary" onClick={() => setStep("configure")}>Try again</button>
          </>
        ) : (
          <>
            <span className="muted small">
              {cancelling ? "Stopping and cleaning up…" : "The first start downloads a small Linux image and takes a few minutes."}
            </span>
            <button className="button" onClick={cancel} disabled={cancelling}>Cancel</button>
          </>
        )
      }
    >
      {step === "done" && <DoneText info={info} options={options} />}
      {error && <p className="error-text">{error}</p>}
      <pre className="log-box short" ref={box}>{lines.join("\n") || "Starting…"}</pre>
    </Modal>
  );
}

/** How to use Docker now, based on the choices made in the wizard. */
function DoneText({ info, options }: { info: Detection; options: BundledOptions }) {
  const shared = options.mounts.map((f) => tildePath(f, info.home)).join(", ");
  const newWindow = options.add_to_shell_path || options.docker_scope === "project_folders";
  return (
    <>
      <p>
        Docker is ready.{" "}
        {options.docker_scope === "everywhere" ? (
          <>Run <span className="mono">docker</span> and <span className="mono">docker compose</span> as usual.</>
        ) : options.docker_scope === "project_folders" ? (
          <>
            In {shared || "your shared folders"} (your shared folders), <span className="mono">docker</span> and{" "}
            <span className="mono">docker compose</span> use Colima Desktop. Elsewhere, your usual Docker.
          </>
        ) : (
          <>
            Use <span className="mono">docker --context colima-desktop …</span>, or choose when docker uses Colima
            Desktop in Settings.
          </>
        )}
        {newWindow && " Open a new Terminal window first."}
      </p>
      {!info.docker_command && !options.add_to_shell_path && (
        <p className="muted">
          There's no docker command on this Mac yet: turn on "Add the docker command to Terminal" in Settings.
        </p>
      )}
      <p className="muted">
        {shared ? (
          <>
            Keep projects in a shared folder ({shared}) so bind mounts like <span className="mono">./src:/app</span>{" "}
            work.
          </>
        ) : (
          <>
            No folders are shared, so bind mounts like <span className="mono">./src:/app</span> won't see your files.
            Use volumes instead.
          </>
        )}
      </p>
    </>
  );
}
