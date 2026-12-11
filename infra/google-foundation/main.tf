terraform {
  required_version = ">= 1.10, < 2.0"
  required_providers {
    google = { source = "hashicorp/google", version = "~> 7.46.0" }
  }
}

provider "google" {
  project               = local.project
  region                = local.region
  user_project_override = true
  billing_project       = local.project
}

provider "google" {
  alias                 = "bootstrap"
  project               = local.project
  region                = local.region
  user_project_override = false
}

locals {
  project      = "multicloud-photo-gallery"
  number       = "989570825414"
  region       = "us-central1"
  state_bucket = "${local.project}-${local.number}-tfstate"
  apis = toset([
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com",
    "cloudfunctions.googleapis.com",
    "eventarc.googleapis.com",
    "firestore.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "pubsub.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "sts.googleapis.com",
  ])
}

resource "google_project_service" "resource_manager" {
  provider           = google.bootstrap
  service            = "cloudresourcemanager.googleapis.com"
  disable_on_destroy = false
}

resource "google_project_service" "api" {
  for_each           = local.apis
  service            = each.key
  disable_on_destroy = false
  depends_on         = [google_project_service.resource_manager]
}

resource "google_service_account" "gallery" {
  for_each     = toset(["api", "worker", "trigger", "build", "ci-plan", "ci-deploy"])
  account_id   = "gallery-${each.key}"
  display_name = "Gallery ${each.key}"
  depends_on   = [google_project_service.api]
}

resource "google_firestore_database" "photos" {
  name                              = "(default)"
  location_id                       = local.region
  type                              = "FIRESTORE_NATIVE"
  delete_protection_state           = "DELETE_PROTECTION_ENABLED"
  point_in_time_recovery_enablement = "POINT_IN_TIME_RECOVERY_DISABLED"
  depends_on                        = [google_project_service.api]
  lifecycle { prevent_destroy = true }
}

resource "google_firestore_field" "expiry" {
  database   = google_firestore_database.photos.name
  collection = "photos"
  field      = "expiresAt"
  ttl_config {}
}

resource "google_storage_bucket" "assets" {
  for_each                    = { originals = 45, thumbnails = 45, sources = 90 }
  name                        = "${local.project}-${local.number}-${each.key}"
  location                    = "US-CENTRAL1"
  public_access_prevention    = "enforced"
  uniform_bucket_level_access = true
  force_destroy               = false
  soft_delete_policy { retention_duration_seconds = 0 }
  lifecycle_rule {
    condition { age = each.value }
    action { type = "Delete" }
  }
}

resource "google_artifact_registry_repository" "gallery" {
  repository_id = "gallery"
  location      = local.region
  format        = "DOCKER"
  depends_on    = [google_project_service.api]
  cleanup_policies {
    id     = "older-than-one-week"
    action = "DELETE"
    condition {
      tag_state  = "ANY"
      older_than = "604800s"
    }
  }
  cleanup_policies {
    id     = "keep-two-per-image"
    action = "KEEP"
    most_recent_versions { keep_count = 2 }
  }
}

resource "google_secret_manager_secret" "hmac" {
  secret_id = "gallery-upload-hmac"
  replication {
    user_managed {
      replicas { location = local.region }
    }
  }
  depends_on = [google_project_service.api]
}

resource "google_secret_manager_secret_iam_member" "runtime" {
  for_each  = toset(["api", "worker"])
  secret_id = google_secret_manager_secret.hmac.id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.gallery[each.key].member
}

locals {
  asset_roles = {
    api-originals     = ["api", "originals", "roles/storage.objectUser"]
    api-thumbnails    = ["api", "thumbnails", "roles/storage.objectUser"]
    worker-originals  = ["worker", "originals", "roles/storage.objectViewer"]
    worker-thumbnails = ["worker", "thumbnails", "roles/storage.objectUser"]
    build-sources     = ["build", "sources", "roles/storage.objectViewer"]
    ci-deploy-sources = ["ci-deploy", "sources", "roles/storage.objectUser"]
  }
}

resource "google_storage_bucket_iam_member" "assets" {
  for_each = local.asset_roles
  bucket   = google_storage_bucket.assets[each.value[1]].name
  role     = each.value[2]
  member   = google_service_account.gallery[each.value[0]].member
}

resource "google_artifact_registry_repository_iam_member" "push" {
  for_each   = toset(["build", "ci-deploy"])
  location   = google_artifact_registry_repository.gallery.location
  repository = google_artifact_registry_repository.gallery.name
  role       = "roles/artifactregistry.writer"
  member     = google_service_account.gallery[each.key].member
}

data "google_storage_project_service_account" "storage" {
  project = local.project
}

locals {
  project_roles = {
    api-firestore    = ["api", "roles/datastore.user"]
    worker-firestore = ["worker", "roles/datastore.user"]
    trigger-eventarc = ["trigger", "roles/eventarc.eventReceiver"]
    build-logging    = ["build", "roles/logging.logWriter"]
    plan-run         = ["ci-plan", "roles/run.viewer"]
    plan-functions   = ["ci-plan", "roles/cloudfunctions.viewer"]
    plan-quota       = ["ci-plan", "roles/serviceusage.serviceUsageConsumer"]
    deploy-run       = ["ci-deploy", "roles/run.admin"]
    deploy-functions = ["ci-deploy", "roles/cloudfunctions.developer"]
    deploy-quota     = ["ci-deploy", "roles/serviceusage.serviceUsageConsumer"]
  }
}

resource "google_project_iam_member" "gallery" {
  for_each = local.project_roles
  project  = local.project
  role     = each.value[1]
  member   = google_service_account.gallery[each.value[0]].member
}

resource "google_project_iam_member" "storage_events" {
  project    = local.project
  role       = "roles/pubsub.publisher"
  member     = "serviceAccount:${data.google_storage_project_service_account.storage.email_address}"
  depends_on = [google_project_service.api]
}

# Cloud Functions copies the release archive into a Google-managed bucket before Cloud Build.
resource "google_project_iam_member" "build_managed_source" {
  project = local.project
  role    = "roles/storage.objectViewer"
  member  = google_service_account.gallery["build"].member
  condition {
    title       = "Read gallery function staged source"
    description = "Grant access before Google creates its managed function source bucket."
    expression  = "resource.name.startsWith('projects/_/buckets/gcf-v2-sources-${local.number}-${local.region}/objects/gallery-thumbnail/')"
  }
}

resource "google_service_account_iam_member" "deploy_act_as" {
  for_each           = toset(["api", "worker", "trigger", "build"])
  service_account_id = google_service_account.gallery[each.key].name
  role               = "roles/iam.serviceAccountUser"
  member             = google_service_account.gallery["ci-deploy"].member
}
