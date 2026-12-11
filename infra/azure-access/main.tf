terraform {
  required_version = ">= 1.10, < 2.0"
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 4.0" }
    azuread = { source = "hashicorp/azuread", version = "~> 3.0" }
  }
}

locals {
  subscription = "6e677458-50ef-49e6-9698-6b7c8c351b9a"
  tenant       = "eaa613f8-011d-4a18-8ecc-07b4a8983058"
  github_repo  = "repo:Thaelith@211211884/multicloud-photo-gallery@1492417005"
}

provider "azurerm" {
  features {}
  subscription_id                 = local.subscription
  tenant_id                       = local.tenant
  resource_provider_registrations = "none"
}

provider "azuread" { tenant_id = local.tenant }

resource "azurerm_resource_provider_registration" "web" {
  name = "Microsoft.Web"
}

resource "azurerm_resource_group" "gallery" {
  name     = "rg-multicloud-photo-gallery"
  location = "westeurope"
}

resource "azuread_application_registration" "github" {
  for_each     = toset(["plan", "deploy"])
  display_name = "MultiCloud-Gallery-GitHub-${each.key}"
}

resource "azuread_service_principal" "github" {
  for_each  = azuread_application_registration.github
  client_id = each.value.client_id
}

resource "azuread_application_federated_identity_credential" "github" {
  for_each       = azuread_application_registration.github
  application_id = each.value.id
  display_name   = "github-${each.key}"
  audiences      = ["api://AzureADTokenExchange"]
  issuer         = "https://token.actions.githubusercontent.com"
  subject        = "${local.github_repo}:${each.key == "deploy" ? "ref:refs/heads/main" : "pull_request"}"
}

resource "azurerm_role_assignment" "reader" {
  scope                = azurerm_resource_group.gallery.id
  role_definition_name = "Reader"
  principal_id         = azuread_service_principal.github["plan"].object_id
}

resource "azurerm_role_definition" "deploy" {
  name  = "MultiCloud Gallery Static Site Deployer"
  scope = azurerm_resource_group.gallery.id
  permissions {
    actions = [
      "Microsoft.Resources/subscriptions/resourceGroups/read",
      "Microsoft.Web/staticSites/read",
      "Microsoft.Web/staticSites/write",
      "Microsoft.Web/staticSites/delete",
      "Microsoft.Web/staticSites/listSecrets/action"
    ]
  }
  assignable_scopes = [azurerm_resource_group.gallery.id]
}

resource "azurerm_role_assignment" "deploy" {
  scope              = azurerm_resource_group.gallery.id
  role_definition_id = azurerm_role_definition.deploy.role_definition_resource_id
  principal_id       = azuread_service_principal.github["deploy"].object_id
}

output "client_ids" {
  value = { for key, app in azuread_application_registration.github : key => app.client_id }
}
