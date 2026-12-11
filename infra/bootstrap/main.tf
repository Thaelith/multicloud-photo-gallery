terraform {
  required_version = ">= 1.10, < 2.0"
  required_providers {
    google = { source = "hashicorp/google", version = "~> 7.0" }
  }
}

provider "google" {
  project = "multicloud-photo-gallery"
  region  = "us-central1"
}

# This first stack starts locally. Copy ../backend.gcs to backend.tf after apply.
resource "google_storage_bucket" "state" {
  name                        = "multicloud-photo-gallery-989570825414-tfstate"
  location                    = "US-CENTRAL1"
  public_access_prevention    = "enforced"
  uniform_bucket_level_access = true
  force_destroy               = false

  versioning { enabled = true }
  soft_delete_policy { retention_duration_seconds = 604800 }

  lifecycle_rule {
    condition {
      with_state                 = "ARCHIVED"
      days_since_noncurrent_time = 30
      num_newer_versions         = 5
    }
    action { type = "Delete" }
  }
  lifecycle { prevent_destroy = true }
}

output "bucket" { value = google_storage_bucket.state.name }
