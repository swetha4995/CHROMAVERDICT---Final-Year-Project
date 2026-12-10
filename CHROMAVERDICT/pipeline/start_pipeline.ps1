# Start the CHROMAVERDICT analysis pipeline (FastAPI) for the mobile app.
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File CHROMAVERDICT\pipeline\start_pipeline.ps1
# The phone must be on the same Wi-Fi; set EXPO_PUBLIC_PIPELINE_URL in mobile/.env to http://<this laptop's IPv4>:8000
Set-Location $PSScriptRoot
$env:SUPABASE_URL             = 'https://zjulfmqougbngpffoldk.supabase.co'
$env:SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_MMVFb4x746x6aBr15SbW3w_hH5jsd2S'
$env:VERIFY_BASE_URL          = 'https://chromaverdict-seven.vercel.app/'   # report QR opens the website's 'Verify a report' panel
$env:SIGNING_KEY_PATH         = Join-Path $PSScriptRoot 'signing.pem'   # private, never committed
$env:DATA_DIR                 = Join-Path $PSScriptRoot 'data'
if (-not (Test-Path $env:SIGNING_KEY_PATH)) {
  python -c "from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey as K; from cryptography.hazmat.primitives import serialization as s; open('signing.pem','wb').write(K.generate().private_bytes(s.Encoding.PEM, s.PrivateFormat.PKCS8, s.NoEncryption()))"
  Write-Host 'Created a new signing key: signing.pem'
}
$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.PrefixOrigin -eq 'Dhcp' } | Select-Object -First 1).IPAddress
Write-Host "Pipeline on http://${ip}:8000  (health check: http://${ip}:8000/health)  Ctrl+C to stop"
python -m uvicorn chromaverdict.api:app --host 0.0.0.0 --port 8000
