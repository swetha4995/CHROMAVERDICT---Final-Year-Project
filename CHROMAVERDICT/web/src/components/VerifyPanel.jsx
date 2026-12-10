import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FileCheck2, FileUp, ShieldAlert, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { fmtDateTime } from '../lib/format';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 25 * 1024 * 1024;

async function sha256Hex(file) {
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Checks a signed PDF report from the mobile app. The PDF never leaves the browser:
 * only its SHA-256 fingerprint is compared with the one stored when it was signed.
 * Opened from the report's QR code as  ?session=<id>  the session field is pre-filled.
 */
export default function VerifyPanel() {
  const [session, setSession] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [drag, setDrag] = useState(false);
  const ref = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get('session');
    if (s && UUID.test(s)) {
      setSession(s);
      setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 600);
    }
  }, []);

  const pick = (f) => {
    setResult(null);
    if (!f) return;
    if (f.type !== 'application/pdf' && !f.name.toLowerCase().endsWith('.pdf')) { setResult({ kind: 'error', text: 'Choose the PDF report file.' }); return; }
    if (f.size > MAX_BYTES) { setResult({ kind: 'error', text: 'File is larger than 25 MB.' }); return; }
    setFile(f);
  };

  const verify = async () => {
    const id = session.trim();
    if (!UUID.test(id)) { setResult({ kind: 'error', text: 'Enter the session ID printed on the report.' }); return; }
    if (!file) { setResult({ kind: 'error', text: 'Choose the PDF report to check.' }); return; }
    setBusy(true); setResult(null);
    try {
      const sha = await sha256Hex(file);
      const { data, error } = await supabase.rpc('verify_report', { p_session: id, p_sha256: sha });
      if (error) throw error;
      const row = data?.[0];
      if (!row) setResult({ kind: 'nomatch', text: 'No signed report exists for this session.', sha });
      else if (row.result === 'MATCH') setResult({ kind: 'match', row, sha });
      else setResult({ kind: 'nomatch', row, sha,
        text: row.status === 'revoked' ? 'This report was revoked by its signer.' : 'The file differs from the signed original — it may have been edited.' });
    } catch (e) {
      setResult({ kind: 'error', text: `Could not check the report: ${e.message || e}` });
    } finally { setBusy(false); }
  };

  return (
    <motion.section ref={ref} className="card verify" initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45, duration: 0.6 }}>
      <header className="panel-head">
        <h2><FileCheck2 size={17} className="h-icon" /> Verify a report</h2>
      </header>
      <p className="muted small">Check that a strip-test PDF from the mobile app is genuine and unchanged. The file stays on your device; only its fingerprint is compared.</p>

      <label className="field">
        <span className="small muted">Session ID</span>
        <input className="input mono" value={session} spellCheck={false} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
          onChange={(e) => { setSession(e.target.value); setResult(null); }} />
      </label>

      <div className={`drop ${drag ? 'over' : ''} ${file ? 'has' : ''}`} role="button" tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click(); }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}>
        <FileUp size={20} />
        <span className="small">{file ? file.name : 'Drop the PDF here or click to choose'}</span>
        <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => pick(e.target.files?.[0])} />
      </div>

      <button className="btn primary verify-btn" disabled={busy} onClick={verify}>
        {busy ? <span className="loader" /> : <ShieldCheck size={16} />} {busy ? 'Checking…' : 'Verify report'}
      </button>

      <AnimatePresence mode="wait">
        {result && (
          <motion.div key={result.kind + (result.sha || '')} className={`verdict v-${result.kind}`}
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {result.kind === 'match' ? <ShieldCheck size={22} /> : <ShieldAlert size={22} />}
            <div>
              <p className="verdict-title">
                {result.kind === 'match' ? 'Authentic — matches the signed report' : result.kind === 'error' ? 'Check not completed' : 'Not verified'}
              </p>
              {result.text && <p className="small">{result.text}</p>}
              {result.row && <p className="small muted">Signed by {result.row.signer_label} · {fmtDateTime(result.row.signed_at)}</p>}
              {result.sha && <p className="small muted mono sha" title={result.sha}>SHA-256 {result.sha.slice(0, 16)}…</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
