param(
    [ValidatePattern('^https://[a-z0-9-]+(\.[a-z0-9-]+)*\.azurestaticapps\.net$')]
    [string]$FrontendOrigin
)

$ErrorActionPreference = 'Stop'
$tenantId = 'eaa613f8-011d-4a18-8ecc-07b4a8983058'
$frontendId = '04d4d8a6-c072-478a-b388-ac7292358be9'
$apiId = 'a66c202e-5f4f-4ad2-8704-6a61f13a588e'
$scopeId = '8cb2634d-c8f0-4e65-90e8-c4e2264d7b2d'

if ((az account show --query tenantId -o tsv) -ne $tenantId) {
    throw 'Select the project Entra tenant in Azure CLI before continuing.'
}

function Get-Application([string]$ClientId) {
    $application = az ad app show --id $ClientId -o json
    if ($LASTEXITCODE -ne 0) { throw "Cannot read registration $ClientId." }
    return $application | ConvertFrom-Json -AsHashtable
}

function Update-Application([string]$ObjectId, [hashtable]$Changes) {
    $bodyPath = [IO.Path]::GetTempFileName()
    try {
        $Changes | ConvertTo-Json -Depth 10 -Compress | Set-Content -LiteralPath $bodyPath -Encoding utf8NoBOM
        az rest --method PATCH --url "https://graph.microsoft.com/v1.0/applications/$ObjectId" --body "@$bodyPath" --output none
        if ($LASTEXITCODE -ne 0) { throw "Cannot update registration $ObjectId." }
    } finally {
        Remove-Item -LiteralPath $bodyPath -ErrorAction SilentlyContinue
    }
}

$api = Get-Application $apiId
$frontend = Get-Application $frontendId
$otherScopes = @($api.api.oauth2PermissionScopes | Where-Object { $_.value -ne 'access_as_user' })
$existingScope = $api.api.oauth2PermissionScopes | Where-Object { $_.value -eq 'access_as_user' }
if ($existingScope) { $scopeId = $existingScope.id }
$scope = @{
    id = $scopeId
    value = 'access_as_user'
    isEnabled = $true
    type = 'User'
    adminConsentDisplayName = 'Access the Photo Gallery API'
    adminConsentDescription = 'Allow the gallery to manage photos owned by the signed-in user.'
    userConsentDisplayName = 'Access your photo gallery'
    userConsentDescription = 'Allow the gallery to upload, view, and delete your photos.'
}
Update-Application $api.id @{
    identifierUris = @(($api.identifierUris + "api://$apiId") | Select-Object -Unique)
    api = @{ requestedAccessTokenVersion = 2; oauth2PermissionScopes = @($otherScopes + $scope) }
}

$otherPermissions = @($frontend.requiredResourceAccess | Where-Object { $_.resourceAppId -ne $apiId })
$galleryAccess = @($frontend.requiredResourceAccess |
    Where-Object { $_.resourceAppId -eq $apiId } |
    ForEach-Object { $_.resourceAccess } |
    Where-Object { $_.id -ne $scopeId })
$permissions = @($otherPermissions + @{
    resourceAppId = $apiId
    resourceAccess = @($galleryAccess + @{ id = $scopeId; type = 'Scope' })
})
$redirects = @($frontend.spa.redirectUris + @('http://localhost:5173', 'http://localhost:5173/redirect.html'))
if ($FrontendOrigin) { $redirects += @($FrontendOrigin, "$FrontendOrigin/redirect.html") }
Update-Application $frontend.id @{
    requiredResourceAccess = $permissions
    spa = @{ redirectUris = @($redirects | Select-Object -Unique) }
}

$updatedApi = Get-Application $apiId
$updatedFrontend = Get-Application $frontendId
[ordered]@{
    accessTokenVersion = $updatedApi.api.requestedAccessTokenVersion
    apiScope = ($updatedApi.api.oauth2PermissionScopes | Where-Object { $_.id -eq $scopeId }).value
    spaRedirectUris = $updatedFrontend.spa.redirectUris
    delegatedPermission = [bool]($updatedFrontend.requiredResourceAccess |
        Where-Object { $_.resourceAppId -eq $apiId } |
        ForEach-Object { $_.resourceAccess } |
        Where-Object { $_.id -eq $scopeId -and $_.type -eq 'Scope' })
} | ConvertTo-Json -Depth 5
