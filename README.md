# Multi-Cloud Photo Gallery

A private photo gallery for a university cloud computing project. Sign in with Microsoft, upload a JPEG, PNG, or WebP, and watch its thumbnail appear. Each user can view and delete their own photos.

[Open the deployed gallery](https://yellow-pebble-07e63560f.5.azurestaticapps.net)

## Architecture

```mermaid
flowchart LR
  Browser["Browser running the Azure-hosted SPA"]
  subgraph Azure["Microsoft Azure"]
    SWA["Static Web Apps · Free"]
    Entra["Microsoft Entra ID"]
  end
  subgraph Google["Google Cloud · us-central1"]
    API["Cloud Run · gallery-api"]
    DB[("Firestore Native")]
    Originals[("Private GCS · originals")]
    Thumbnails[("Private GCS · thumbnails")]
    Event["Eventarc · object finalized"]
    Worker["Gen 2 function · gallery-thumbnail"]
    Key["Secret Manager · upload HMAC"]
    Registry["Artifact Registry and Cloud Build"]
    State[("Private GCS · Terraform state")]
    GA["Google Analytics 4"]
  end
  CI["GitHub Actions"]
  Browser -->|"Loads SPA over HTTPS"| SWA
  Browser <-->|"Authorization code and PKCE"| Entra
  Browser <-->|"Cross-cloud HTTPS · Entra bearer token"| API
  Browser -->|"upload_photo · image format"| GA
  API -->|"Create processing record and read owner data"| DB
  API -->|"Write original and signed metadata"| Originals
  API -->|"Read thumbnail"| Thumbnails
  Originals --> Event
  Event -->|"Authenticated invocation"| Worker
  Worker -->|"Read exact generation"| Originals
  Worker -->|"Write 600 px WebP"| Thumbnails
  Worker -->|"Set ready or failed"| DB
  Key --> API
  Key --> Worker
  CI -->|"Azure OIDC and runtime deployment token"| SWA
  CI -->|"Google OIDC federation"| Registry
  CI -->|"Terraform GCS backend"| State
  Registry --> API
  Registry --> Worker
```

Azure serves the React, TypeScript, and Vite bundle and hosts the Entra registrations. The browser calls Cloud Run directly over HTTPS. Google Cloud co-locates the API, private data, native storage events, and worker in Iowa.

1. MSAL requests the API's delegated `access_as_user` scope using the Entra `common` authority and authorization code flow with PKCE. The dedicated `/redirect.html` page implements the MSAL v5 redirect bridge.
2. The API verifies RS256 signatures against Microsoft's v2 OIDC discovery and signing keys. It checks key issuer, token tenant and issuer, exact API audience, v2 token version, SPA client, token validity, subject, and delegated scope. Personal accounts use consumer tenant `9188040d-6c67-4c5b-b112-36a304b66dad`. The server derives ownership from the verified issuer and subject. [Microsoft access token validation](https://learn.microsoft.com/entra/identity-platform/access-tokens)
3. The API validates image content and dimensions, creates a Firestore record, and saves the original to a private bucket. A Secret Manager key signs the source bucket, photo ID, and opaque owner metadata. The worker verifies this signature before accessing data or changing status.
4. Eventarc delivers original object-finalized events. The worker reads the exact generation, produces a thumbnail, and updates the record in a Firestore transaction. Conditional writes protect against duplicate deliveries. The worker reconciles deletion races and retries transient cloud failures. The browser polls while a photo is processing.
5. The API checks ownership before returning private image bytes or deleting the original, thumbnail, and record. CORS limits browser access to the Azure origin and localhost development. With a GA4 Measurement ID configured, the browser reports `upload_photo` after a successful upload with only the image format as a custom parameter.

## Local development

Use Node.js 24, npm, Git, Terraform 1.17.3, Azure CLI, and Google Cloud CLI. Local development and bootstrap run on Windows with PowerShell. The release builds its API container on a Linux GitHub-hosted runner.

```powershell
npm ci
npm --prefix frontend ci
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npm --prefix frontend run build
terraform fmt -check -recursive infra
```

Copy `frontend/.env.example` to `frontend/.env.local` and run `npm --prefix frontend run dev`. Set `VITE_API_URL` to the deployed API for a live test. To run the API locally, leave that URL at localhost, build the backend, and run `npm start` with `ORIGINAL_BUCKET`, `THUMBNAIL_BUCKET`, `ENTRA_API_ID`, `ENTRA_FRONTEND_ID`, `ALLOWED_ORIGINS=http://localhost:5173`, and authorized Google ADC. Inject `UPLOAD_HMAC_KEY` from the authorized environment's Secret Manager version directly into the process. Keep the key out of env files and shell history. Local uploads targeting the deployed project use its real worker and need the same key version. Use the mocked tests for offline development.

## Terraform and deployment

The owner provided the Azure subscription and Entra tenant, Google project `multicloud-photo-gallery` with billing and ADC, the public GitHub repository, two Entra sign-in registrations, the GA4 property, and separate monthly budget alerts. These account-level prerequisites are prepared outside the app stacks. Terraform creates independent federated deployment identities, and [set-entra.ps1](scripts/set-entra.ps1) configures the existing sign-in registrations. The owner creates the GA4 web stream and performs personal-account consent.

Review the [cost estimate](docs/costs.md#estimated-monthly-costs) and obtain approval before applying plans that create billable resources. Each stack uses its own state prefix.

| Stack               | Resources                                                                                   | Operator         |
| ------------------- | ------------------------------------------------------------------------------------------- | ---------------- |
| `bootstrap`         | Protected and versioned GCS state bucket                                                    | Project owner    |
| `azure-access`      | Microsoft.Web registration, group, GitHub OIDC identities and roles                         | Project owner    |
| `google-foundation` | Required APIs, Firestore, GCS, Secret Manager, Artifact Registry, runtime and CI identities | Project owner    |
| `azure`             | Static Web Apps Free                                                                        | Release workflow |
| `google-app`        | Cloud Run, Gen 2 function and Eventarc, scoped invocation                                   | Release workflow |

On a fresh project, initialize `infra/bootstrap` locally, save and review `terraform plan -out=bootstrap.tfplan`, and apply it. From the repo root, copy the backend template and migrate:

```powershell
Copy-Item infra/backend.gcs infra/bootstrap/backend.tf
terraform -chdir=infra/bootstrap init -migrate-state '-backend-config=bucket=multicloud-photo-gallery-989570825414-tfstate' '-backend-config=prefix=bootstrap'
```

For every other stack, copy `infra/backend.gcs` into its directory as `backend.tf` and initialize with the same state bucket and the stack's own prefix. Initialize `azure` and `google-app` once with owner credentials before the first PR so read-only CI can open both default workspaces. Use the remote backend for subsequent runs, including any work in another checkout. The generated backend files and local plans are ignored.

Plan and apply `azure-access` and `google-foundation` using the owner CLI sessions. If a fresh project has its Cloud Resource Manager API disabled, use a Terraform plan and apply targeting `google_project_service.resource_manager` first, then apply the full foundation. Configure the existing registrations with `pwsh -File scripts/set-entra.ps1`, then run it again with `-FrontendOrigin https://<hostname>.azurestaticapps.net` once the site exists.

If Microsoft Graph reports insufficient privileges, a registration owner can use **App registrations → API registration → Expose an API** to set the identifier URI and delegated `access_as_user` scope, and **Manifest** to set `api.requestedAccessTokenVersion` to `2`. Under **Frontend registration → Authentication → Single-page application**, add the root and `/redirect.html` URLs for localhost and production. Under **API permissions → Add a permission → My APIs**, select the gallery API's delegated scope.

Run `pwsh -File scripts/seed-hmac.ps1` to create the first Secret Manager version. The script passes the random payload over standard input. Terraform and GitHub contain only the secret reference. Set GitHub repository variables `AZURE_PLAN_CLIENT_ID` and `AZURE_DEPLOY_CLIENT_ID` from the `azure-access` stack's `client_ids` output. Google workload federation uses the numeric repository and owner IDs plus the workflow, event, and ref. Azure distinguishes the pull request subject from main using GitHub's immutable OIDC subjects, which include the numeric IDs. Give write access to the repository only to trusted contributors. [GitHub OIDC subject reference](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims)

- Pull requests install packages, check formatting, lint, types, audit dependencies, run tests, build both apps, and validate every Terraform stack. Same-repository PRs use read-only OIDC identities to plan the two application stacks. Forks receive credential-free checks. The owner reviews privileged foundation plans from the CLI.
- Merges to `main` use Azure and Google OIDC to apply the Azure app, publish the immutable API image and content-addressed worker archive, apply the Google runtimes, and build the frontend using the actual API URL. The Azure CLI obtains the Static Web Apps upload token, which the workflow masks immediately and passes to the supported Azure deployment action. The final step smoke-tests the frontend, redirect bridge, API, authentication rejection, and CORS. [Azure Static Web Apps deployment token](https://learn.microsoft.com/azure/static-web-apps/static-web-apps-cli-deploy) · [Google deployment pipeline federation](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)

On a new Google project, Eventarc's service agent grant can take a few minutes to propagate. The release replans and retries once when Google returns that specific error. [Eventarc troubleshooting](https://docs.cloud.google.com/eventarc/docs/troubleshooting)

### Google Analytics

1. Open [Google Analytics](https://analytics.google.com/) and select **MultiCloud Photo Gallery** (property `569288282`).
2. Go to **Admin → Data collection and modification → Data streams → Add stream → Web**. Enter the actual Azure HTTPS origin, name it **Multi-Cloud Photo Gallery Web**, turn off Enhanced measurement for the demo, and select **Create stream**.
3. Copy its Measurement ID, set GitHub Actions variable `GA4_MEASUREMENT_ID`, and run **Deploy production** on `main`.
4. Visit the deployed site with analytics blocking disabled. Sign in and upload a non-sensitive photo. Under **Reports → Realtime**, verify `upload_photo` in **Event count by Event name**. DebugView with Google Tag Assistant is also suitable. Capture evidence without personal data.

## Submission evidence

- [Watch the demo on YouTube](https://www.youtube.com/watch?v=H7ilUay45hA) · Unlisted · 6 minutes 59 seconds
- [Verification checklist](docs/verification.md)
- [Recording guide](docs/demo.md)

### Billing evidence

Google Cloud Billing reported **TRY 0.06 gross usage**, **TRY 0.06 savings**, and **TRY 0.00 net** for 1–12 December 2026. Azure Cost Management showed **no reported costs** for December 2026 when captured. The Azure site uses the **Free** SKU.

| Provider     | Cost and service evidence                                                                                     | Budget and credits                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Azure        | [Cost analysis](docs/evidence/azure-cost.png) · [Static Web Apps Free SKU](docs/evidence/azure-free-tier.png) | [USD 5 monthly budget](docs/evidence/azure-budget.png)                                                                                                        |
| Google Cloud | [Billing overview](docs/evidence/gcp-cost.png)                                                                | [TRY 260 monthly budget](docs/evidence/gcp-budget.png) · [TRY 4,054.24 in available promotional credits, approximately USD 80](docs/evidence/gcp-credits.png) |

See the [cost breakdown](docs/costs.md) for reporting scope and monthly estimates.

### Contributions

**Efkan Ertaş** is the sole student contributor and project owner. Efkan prepared the cloud accounts, approved provisioning, manually tested the live gallery, recorded the demo, and supplied the billing evidence. OpenAI Codex assisted with application code, Terraform, CI/CD, testing, troubleshooting, and documentation.

## Limitations

The gallery lists the latest 100 photos per account. Photos expire after 45 days, and Firestore TTL and GCS lifecycle cleanup run asynchronously. Images must be still JPEG, PNG, or WebP files up to 5 MiB and 16 megapixels, with neither side longer than 6,000 pixels. For HMAC rotation, pause uploads, let pending events drain, add a secret version operationally, and redeploy both runtimes with `GALLERY_HMAC_VERSION` set to the new numeric version. Keep the previous version until both deployments and event processing are confirmed.

## Cleanup after evidence collection

Obtain the owner's explicit approval before teardown. Once approved, disable production deploys and check the project, subscription, and remote state prefix before each destroy plan.

1. With owner permissions, plan destruction of `google-app` using its current Terraform `release` output as a variable JSON file. Review and apply the plan to remove Cloud Run, the function, and Eventarc. Review and destroy the `azure` site. Retain access identities and state until these steps finish.
2. Export any application data needed for evidence. After verifying the exact GCS paths, empty only the `-originals`, `-thumbnails`, and `-sources` gallery buckets. Terraform refuses to destroy these buckets while they contain objects. Check for function build buckets created by Google and remove them only after verifying that they belong to this function.
3. Remove Firestore's Terraform `prevent_destroy` guard and set `delete_protection_state` to `DELETE_PROTECTION_DISABLED`. Review and apply that change before reviewing and applying the `google-foundation` destroy plan. Retain the project, budgets, and owner-created resources. Destroy `azure-access` after the app. If Microsoft.Web now supports unrelated Azure resources, preserve the registration and remove its state binding with `terraform state rm azurerm_resource_provider_registration.web` before planning destruction.
4. Keep the state bucket until the four downstream stacks have been verified as destroyed. Save private state backups and migrate `bootstrap` back to local state by removing its generated `backend.tf` and running `terraform init -migrate-state`. Verify that the local state lists the intended bucket. Then remove the bootstrap `prevent_destroy` guard, empty only the state bucket including archived generations, review the destroy plan, and apply it. Recoverable soft-deleted state versions expire according to the configured retention.
