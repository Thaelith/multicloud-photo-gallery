locals {
  github_repo = "Thaelith/multicloud-photo-gallery"
  contexts = {
    plan   = "assertion.event_name == 'pull_request' && assertion.workflow_ref.startsWith('${local.github_repo}/.github/workflows/checks.yml@refs/pull/')"
    deploy = "assertion.ref == 'refs/heads/main' && assertion.event_name in ['push', 'workflow_dispatch'] && assertion.workflow_ref == '${local.github_repo}/.github/workflows/deploy.yml@refs/heads/main'"
  }
  app_state_prefixes = ["azure", "google-app"]
}

resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "gallery-github"
  display_name              = "Gallery GitHub Actions"
  depends_on                = [google_project_service.api]
}

resource "google_iam_workload_identity_pool_provider" "github" {
  for_each                           = local.contexts
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = each.key
  display_name                       = "Gallery ${each.key}"
  attribute_mapping = {
    "google.subject"    = "assertion.sub"
    "attribute.context" = each.key == "deploy" ? "'deploy'" : "'plan'"
  }
  attribute_condition = "assertion.repository_id == '1492417005' && assertion.repository_owner_id == '211211884' && (${each.value})"
  oidc { issuer_uri = "https://token.actions.githubusercontent.com" }
}

resource "google_service_account_iam_member" "github" {
  for_each           = local.contexts
  service_account_id = google_service_account.gallery["ci-${each.key}"].name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.context/${each.key}"
}

# GCS's backend lists workspaces at bucket scope. It can only read object bodies in these prefixes.
resource "google_project_iam_custom_role" "state_list" {
  role_id     = "galleryStateList"
  title       = "Gallery state workspace discovery"
  permissions = ["storage.buckets.get", "storage.objects.list"]
  depends_on  = [google_project_service.api]
}

resource "google_storage_bucket_iam_member" "state_list" {
  for_each = local.contexts
  bucket   = local.state_bucket
  role     = google_project_iam_custom_role.state_list.name
  member   = google_service_account.gallery["ci-${each.key}"].member
}

resource "google_storage_bucket_iam_member" "state_files" {
  for_each = local.contexts
  bucket   = local.state_bucket
  role     = each.key == "deploy" ? "roles/storage.objectAdmin" : "roles/storage.objectViewer"
  member   = google_service_account.gallery["ci-${each.key}"].member
  condition {
    title      = "Application state prefixes only"
    expression = join(" || ", [for prefix in local.app_state_prefixes : "resource.name.startsWith('projects/_/buckets/${local.state_bucket}/objects/${prefix}/')"])
  }
}

output "oidc_providers" {
  value = { for key, provider in google_iam_workload_identity_pool_provider.github : key => provider.name }
}

output "ci_accounts" {
  value = { for key in keys(local.contexts) : key => google_service_account.gallery["ci-${key}"].email }
}
