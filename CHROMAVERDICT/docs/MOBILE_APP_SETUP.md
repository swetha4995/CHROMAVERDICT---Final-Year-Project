# Connecting the mobile app to the CHROMAVERDICT system

Everything now uses **one** Supabase project: `neovmuincyfctyadklzm` (the one the mobile app was built on).
The ESP32 bridge writes readings there, the Vercel dashboard reads them, and the mobile app reads the same
readings live and stores strip tests next to them.

```
ESP32 ─USB─▶ bridge.py ─▶ Supabase (neovmuincyfctyadklzm) ◀─▶ Mobile app (Expo)
                              │   readings, devices             │  photo ─▶ pipeline (FastAPI, this PC :8000)
                              ▼                                  ▼
                     Vercel dashboard              test_sessions, analysis_results, evidence, signed reports
```

## 1. Database (once)
1. Supabase dashboard → project **neovmuincyfctyadklzm** → **SQL Editor** → New query.
2. Paste all of [`supabase/setup_all.sql`](../supabase/setup_all.sql) → **Run**.
   It creates `devices`, `readings`, `ingest_reading()` (001), test sessions (002), evidence and
   `verify_report()` (003), and registers the ESP32 `chromaverdict-esp32-01` with the token already in `bridge/.env`.
3. **Authentication → Providers → Email**: keep enabled. For quick testing you can turn off "Confirm email".

Check: `python CHROMAVERDICT/bridge/bridge.py` prints `[sent #1]`, and the dashboard shows the reading.

## 2. Website (Vercel)
`web/src/config.js` now points to the new project. If the Vercel project has the environment variables
`VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` set, update them to the new project too
(Vercel → Project → Settings → Environment Variables), then redeploy.

## 3. Analysis pipeline (runs on the laptop)
```powershell
cd CHROMAVERDICT/pipeline
python -m pip install -r requirements.txt
python -c "from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey as K;from cryptography.hazmat.primitives import serialization as s;open('signing.pem','wb').write(K.generate().private_bytes(s.Encoding.PEM,s.PrivateFormat.PKCS8,s.NoEncryption()))"
$env:SUPABASE_URL="https://neovmuincyfctyadklzm.supabase.co"
$env:SUPABASE_PUBLISHABLE_KEY="<publishable key from mobile/.env>"
$env:SIGNING_KEY_PATH="signing.pem"
$env:VERIFY_BASE_URL="https://neovmuincyfctyadklzm.supabase.co/functions/v1/verify-report"
python -m uvicorn chromaverdict.api:app --host 0.0.0.0 --port 8000
```
`signing.pem` is private and is ignored by git. `data/chart_ph.json` is a starter chart made from the printed
pH chart colours (`tools/make_starter_chart.py`); replace it with a chart calibrated from photos
(`python -m chromaverdict.calibrate_chart …`) for real accuracy.

The phone and laptop must be on the same Wi-Fi. Allow Python through Windows Firewall on port 8000.

## 4. Mobile app
```powershell
cd CHROMAVERDICT/mobile
copy .env.example .env      # on the dev laptop .env already exists
npm install
npx expo run:android        # phone connected by USB with USB debugging on
```
`.env` must contain the new project URL and publishable key, `EXPO_PUBLIC_PIPELINE_URL=http://<laptop IP>:8000`,
and the same `EXPO_PUBLIC_DEVICE_ID` as the bridge (`chromaverdict-esp32-01`).

## 5. Report verification function (optional)
```powershell
npx supabase login
npx supabase functions deploy verify-report --project-ref neovmuincyfctyadklzm --no-verify-jwt
```

## Sample data
`docs/CHROMAVERDICT_Sample_Data.xlsx` (regenerate with `python CHROMAVERDICT/tools/make_sample_excel.py`):
sensor readings with statuses and alerts, pH strip tests with ΔE matching and verdicts, the reference chart,
limits, and a formula-driven summary with charts.
