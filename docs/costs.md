# Cost estimate

The demo target is **$0 net out of pocket**, with a conservative estimate of **under US$2 gross for one month** at the usage below. The estimate covers the gallery only. It excludes taxes and other activity using the billing accounts. The existing $5 alerts provide notifications, and usage can exceed an alert threshold.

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

The small workload fits many free allowances for Cloud Run compute, Firestore, GCS, Eventarc, Pub/Sub, Secret Manager, Logging, and Cloud Build. Artifact storage above its free allowance, Firestore TTL deletes, and international egress can still incur charges. The owner reported at least $10 in Google AI Pro promotional credits. **Coverage of individual billing SKUs remains unverified**, so the owner should check the applicable credit terms and billing breakdown before treating those charges as covered.

See [Azure Static Web Apps Free quotas](https://learn.microsoft.com/azure/static-web-apps/quotas), [Google Cloud Free Tier](https://cloud.google.com/free/docs/free-cloud-features), [Cloud Run pricing](https://cloud.google.com/run/pricing), [network pricing](https://cloud.google.com/network-connectivity/pricing), [Firestore pricing](https://cloud.google.com/firestore/pricing), [Cloud Storage pricing](https://cloud.google.com/storage/pricing), and [Eventarc pricing](https://cloud.google.com/eventarc/pricing).

Originals and thumbnails expire after 45 days. Firestore uses a TTL field for the corresponding metadata. Function source archives expire after 90 days, and the release recreates an expired archive when needed. Artifact Registry keeps two versions of each image and removes older builds after seven days. State is versioned and keeps at least five recent archived versions. The API accepts still images up to 5 MiB, and the worker produces thumbnails up to 600 pixels on the long edge.

## Actual billing evidence

- Azure Cost Management screenshot covering the project resource group and demo period. _Pending owner evidence._
- Google Cloud Billing screenshot filtered to `multicloud-photo-gallery`, showing gross charges, credits, and net charges for the demo period. _Pending owner evidence._
