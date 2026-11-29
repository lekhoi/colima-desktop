import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";
import { checkRequirements, Requirements } from "../api";
import { Modal } from "./Modal";

const COLIMA_URL = "https://github.com/abiosoft/colima";

/**
 * Checks once at launch that this Mac can run the app: Apple Silicon and
 * Colima installed. If not, shows what's needed instead of a broken UI.
 * "Continue anyway" lets you look around regardless.
 */
export function RequirementsDialog() {
  const [req, setReq] = useState<Requirements>();
  const [dismissed, setDismissed] = useState(false);
  const [checking, setChecking] = useState(false);

  const check = async () => {
    setChecking(true);
    try {
      setReq(await checkRequirements());
    } finally {
      setChecking(false);
    }
  };
  useEffect(() => {
    check();
  }, []);

  if (!req || dismissed || (req.apple_silicon && req.colima_path)) return null;

  return (
    <Modal
      title="Colima Desktop needs a few things"
      actions={
        <>
          <button className="button" onClick={() => setDismissed(true)}>
            Continue anyway
          </button>
          <button className="button primary" onClick={check} disabled={checking}>
            {checking ? "Checking…" : "Check again"}
          </button>
        </>
      }
    >
      <p>This Mac is missing something Colima Desktop needs:</p>
      <ul className="checklist">
        <li className={req.apple_silicon ? "ok" : "missing"}>
          <strong>A Mac with Apple Silicon</strong> (M1 or later)
          <div className="muted small">
            {req.apple_silicon
              ? "✓ Found"
              : `✗ This Mac has an Intel processor (${req.arch}). Intel Macs aren't supported yet.`}
          </div>
        </li>
        <li className={req.colima_path ? "ok" : "missing"}>
          <strong>Colima</strong>, which runs Docker in a lightweight VM
          <div className="muted small">
            {req.colima_path ? (
              `✓ Found at ${req.colima_path}`
            ) : (
              <>
                ✗ Not found. Install it with Homebrew, then click "Check again":
                <pre className="code">brew install colima docker{"\n"}colima start</pre>
              </>
            )}
          </div>
        </li>
      </ul>
      <p className="small">
        More about Colima:{" "}
        <a href={COLIMA_URL} onClick={(e) => { e.preventDefault(); openUrl(COLIMA_URL); }}>
          {COLIMA_URL}
        </a>
      </p>
    </Modal>
  );
}
