$ErrorActionPreference = 'Stop'
$project = 'multicloud-photo-gallery'
$secretId = 'gallery-upload-hmac'
$enabled = gcloud secrets versions list $secretId --project=$project --filter='state=ENABLED' --format='value(name)'
if ($LASTEXITCODE -ne 0) { throw 'Could not list secret versions.' }
if ($enabled) {
    Write-Output "Enabled HMAC secret version(s) already exist. No payload was created."
    return
}

# Random bytes stay in memory. stdin avoids command-line arguments or a plaintext file.
$material = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
try {
    $material | gcloud secrets versions add $secretId --project=$project '--data-file=-'
    if ($LASTEXITCODE -ne 0) { throw 'Secret Manager rejected the version.' }
} finally {
    Remove-Variable material
}
