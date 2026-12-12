# Demo recording guide

Keep the recording at or below ten minutes. Use a non-sensitive photo and keep credentials, access-token headers, signed metadata, and personal account details out of the capture.

| Time       | Show                                                                                                                                                                                                                                                                                      |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–1:00  | Open the README diagram. Trace the browser from Azure Static Web Apps to Cloud Run, then show the originals bucket, Eventarc, worker, thumbnails, and Firestore.                                                                                                                          |
| 1:00–5:00  | Open the Azure site and sign in with a personal Microsoft account. Upload a photo and show processing becoming ready. View the original. Find the Firestore record, the two object names, and a `thumbnail_ready` log with the same photo ID. Show the GA4 `upload_photo` Realtime event. |
| 5:00–9:00  | Show the five Terraform stacks, private GCS state prefixes, a real pull request plan, and the merged main deployment. Point to the OIDC steps and Secret Manager reference. Keep secret payloads and state file contents closed.                                                          |
| 9:00–10:00 | Show real billing evidence for both clouds, including credits and the alerts. Mention pagination and lifecycle controls for a larger collection.                                                                                                                                          |

For event evidence, filter Logs Explorer with this query:

```text
resource.type="cloud_run_revision"
resource.labels.service_name="gallery-thumbnail"
jsonPayload.message="thumbnail_ready"
```

For private storage evidence, show **Public access prevention** and **Uniform bucket-level access** on both photo buckets. Request the actual photo object URL from a signed-out context and capture the denied response. The [submission README](../README.md#submission-evidence) links to the completed recording and the billing evidence.
