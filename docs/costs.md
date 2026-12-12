# Cloud costs and billing evidence

## Reported costs

| Provider                              | Reporting scope                                                                            |       Gross usage |     Savings |    Net cost |
| ------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------: | ----------: | ----------: |
| [Google Cloud](evidence/gcp-cost.png) | Billing account overview for 1–12 December 2026. The gallery is listed as the top project. |          TRY 0.06 |    TRY 0.06 |    TRY 0.00 |
| [Azure](evidence/azure-cost.png)      | December 2026 subscription cost analysis at capture                                        | No costs reported | Unavailable | Unavailable |

Azure Cost Management displayed its no-reported-costs message when the screenshot was taken. A final charge for December was unavailable in that view. The [Static Web Apps overview](evidence/azure-free-tier.png) shows the production site's **Free** SKU.

## Budgets and credits

- Azure has a [USD 5 monthly budget](evidence/azure-budget.png).
- Google Cloud has a [TRY 260 monthly budget](evidence/gcp-budget.png) with alerts at 50%, 90%, and 100%. These budget entries provide notifications. Usage may exceed the budget amount.
- The Google Cloud [credits snapshot](evidence/gcp-credits.png) shows eight available Google Developer Program promotional credits of TRY 506.78 each, totaling **TRY 4,054.24**. The project owner reported an approximate equivalent of **USD 80**. The available balance represents capacity for eligible future usage. The cost overview reports savings separately.

## Estimated monthly costs

The demo target is **USD 0 net out of pocket**, with an estimate of **under USD 2 gross for one month** at the usage below. The estimate covers the gallery and excludes taxes and other activity on the billing accounts.

| Resource inventory                                                          | Demo assumptions                                                                                                               | Estimated gross per month before usage-based free allowances |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -----------------------------------------------------------: |
| Azure resource group, Static Web Apps Free, and Entra deployment identities | One production site with less than 100 GB of bandwidth                                                                         |                                                           $0 |
| Cloud Run API and one second-generation thumbnail function in Iowa          | Zero minimum instances, two maximum instances each, 10,000 HTTP requests and 100 thumbnail events, 2,000 combined vCPU-seconds |                                                       <$0.10 |
| Firestore Native and TTL                                                    | One default database, 100,000 reads, 5,000 writes or deletes, less than 0.1 GiB metadata                                       |                                                       <$0.10 |
| GCS originals, thumbnails, function source, and state                       | Up to 1 GB total, 2,000 write operations and 20,000 read operations                                                            |                                                       <$0.10 |
| Eventarc Standard and managed Pub/Sub transport                             | 100 first-party storage events and less than 0.1 GiB transport                                                                 |                                                       <$0.01 |
| Artifact Registry and Cloud Build                                           | 1.5 GB of cached images and 30 build minutes                                                                                   |                                                       <$0.40 |
| Secret Manager, Logging, and OIDC identities                                | One secret version, infrequent startup reads, less than 0.1 GiB logs, six service accounts                                     |                                                       <$0.15 |
| Cloud Run internet egress                                                   | Up to 4 GiB of gallery traffic, including views from Türkiye                                                                   |                                                       <$0.60 |

The small workload fits many free allowances for Cloud Run compute, Firestore, GCS, Eventarc, Pub/Sub, Secret Manager, Logging, and Cloud Build. Artifact storage above its free allowance, Firestore TTL deletes, and international egress can still incur charges. Promotional credit eligibility varies by billing SKU.

See [Azure Static Web Apps Free quotas](https://learn.microsoft.com/azure/static-web-apps/quotas), [Google Cloud Free Tier](https://cloud.google.com/free/docs/free-cloud-features), [Cloud Run pricing](https://cloud.google.com/run/pricing), [network pricing](https://cloud.google.com/network-connectivity/pricing), [Firestore pricing](https://cloud.google.com/firestore/pricing), [Cloud Storage pricing](https://cloud.google.com/storage/pricing), and [Eventarc pricing](https://cloud.google.com/eventarc/pricing).

Originals and thumbnails expire after 45 days. Firestore uses a TTL field for the corresponding metadata. Function source archives expire after 90 days, and the release recreates an expired archive when needed. Artifact Registry keeps two versions of each image and removes older builds after seven days. State is versioned and keeps at least five recent archived versions. The API accepts still images up to 5 MiB, and the worker produces thumbnails up to 600 pixels on the long edge.
