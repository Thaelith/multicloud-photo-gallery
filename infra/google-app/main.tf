terraform {
  required_version = ">= 1.10, < 2.0"
  required_providers {
    google = { source = "hashicorp/google", version = "~> 7.46.0" }
  }
}

variable "frontend_origin" {
  type = string
  validation {
    condition     = can(regex("^https://[a-z0-9-]+(\\.[a-z0-9-]+)*\\.azurestaticapps\\.net$", var.frontend_origin))
    error_message = "Use the HTTPS Static Web Apps default origin without a trailing slash."
  }
}
variable "container_image" {
  type = string
  validation {
    condition     = can(regex("^us-central1-docker\\.pkg\\.dev/multicloud-photo-gallery/gallery/api@sha256:[a-f0-9]{64}$", var.container_image))
    error_message = "Use the immutable API image digest in the gallery Artifact Registry repository."
  }
}
variable "function_object" {
  type = string
  validation {
    condition     = can(regex("^worker/[a-f0-9]{64}\\.zip$", var.function_object))
    error_message = "Use the content-addressed worker archive in the sources bucket."
  }
}
variable "function_generation" {
  type = number
}
variable "hmac_version" {
  type    = string
  default = "1"
  validation {
    condition     = can(regex("^[1-9][0-9]*$", var.hmac_version))
    error_message = "Pin the same numeric Secret Manager version for both runtimes."
  }
}

locals {
  project       = "multicloud-photo-gallery"
  region        = "us-central1"
  bucket_prefix = "multicloud-photo-gallery-989570825414"
  secret        = "gallery-upload-hmac"
  accounts      = { for purpose in ["api", "worker", "build", "trigger"] : purpose => "gallery-${purpose}@${local.project}.iam.gserviceaccount.com" }
  buckets = {
    ORIGINAL_BUCKET  = "${local.bucket_prefix}-originals"
    THUMBNAIL_BUCKET = "${local.bucket_prefix}-thumbnails"
  }
}

provider "google" {
  project               = local.project
  region                = local.region
  user_project_override = true
  billing_project       = local.project
}

resource "google_cloud_run_v2_service" "api" {
  name                 = "gallery-api"
  location             = local.region
  ingress              = "INGRESS_TRAFFIC_ALL"
  invoker_iam_disabled = true
  deletion_protection  = false

  scaling { max_instance_count = 2 }

  template {
    service_account                  = local.accounts.api
    max_instance_request_concurrency = 4
    timeout                          = "30s"
    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }
    containers {
      image = var.container_image
      resources {
        cpu_idle          = true
        startup_cpu_boost = false
        limits            = { cpu = "1", memory = "512Mi" }
      }
      dynamic "env" {
        for_each = merge(local.buckets, {
          ENTRA_API_ID      = "a66c202e-5f4f-4ad2-8704-6a61f13a588e"
          ENTRA_FRONTEND_ID = "04d4d8a6-c072-478a-b388-ac7292358be9"
          ALLOWED_ORIGINS   = "${var.frontend_origin},http://localhost:5173"
        })
        content {
          name  = env.key
          value = env.value
        }
      }
      env {
        name = "UPLOAD_HMAC_KEY"
        value_source {
          secret_key_ref {
            secret  = local.secret
            version = var.hmac_version
          }
        }
      }
    }
  }
}

resource "google_cloudfunctions2_function" "worker" {
  name     = "gallery-thumbnail"
  location = local.region

  build_config {
    runtime           = "nodejs24"
    entry_point       = "makeThumbnail"
    service_account   = "projects/${local.project}/serviceAccounts/${local.accounts.build}"
    docker_repository = "projects/${local.project}/locations/${local.region}/repositories/gallery"
    source {
      storage_source {
        bucket     = "${local.bucket_prefix}-sources"
        object     = var.function_object
        generation = var.function_generation
      }
    }
  }

  service_config {
    service_account_email            = local.accounts.worker
    ingress_settings                 = "ALLOW_INTERNAL_ONLY"
    min_instance_count               = 0
    max_instance_count               = 2
    max_instance_request_concurrency = 1
    available_memory                 = "256M"
    available_cpu                    = "0.333"
    timeout_seconds                  = 45
    all_traffic_on_latest_revision   = true
    environment_variables            = local.buckets
    secret_environment_variables {
      key        = "UPLOAD_HMAC_KEY"
      project_id = local.project
      secret     = local.secret
      version    = var.hmac_version
    }
  }

  event_trigger {
    trigger_region        = local.region
    event_type            = "google.cloud.storage.object.v1.finalized"
    retry_policy          = "RETRY_POLICY_RETRY"
    service_account_email = local.accounts.trigger
    event_filters {
      attribute = "bucket"
      value     = local.buckets.ORIGINAL_BUCKET
    }
  }
}

resource "google_cloud_run_v2_service_iam_member" "worker_invoker" {
  location = local.region
  name     = google_cloudfunctions2_function.worker.name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${local.accounts.trigger}"
}

output "api_url" { value = google_cloud_run_v2_service.api.uri }
output "release" {
  value = {
    frontend_origin     = var.frontend_origin
    container_image     = var.container_image
    function_object     = var.function_object
    function_generation = var.function_generation
    hmac_version        = var.hmac_version
  }
}
