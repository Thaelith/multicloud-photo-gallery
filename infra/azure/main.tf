terraform {
  required_version = ">= 1.10, < 2.0"
  required_providers {
    azapi = { source = "Azure/azapi", version = "~> 2.0" }
  }
}

provider "azapi" {
  subscription_id            = "6e677458-50ef-49e6-9698-6b7c8c351b9a"
  tenant_id                  = "eaa613f8-011d-4a18-8ecc-07b4a8983058"
  skip_provider_registration = true
}

resource "azapi_resource" "site" {
  type      = "Microsoft.Web/staticSites@2024-11-01"
  name      = "multicloud-photo-gallery"
  parent_id = "/subscriptions/6e677458-50ef-49e6-9698-6b7c8c351b9a/resourceGroups/rg-multicloud-photo-gallery"
  location  = "eastus2"
  body = {
    sku        = { name = "Free", tier = "Free" }
    properties = { stagingEnvironmentPolicy = "Disabled", allowConfigFileUpdates = true }
  }
  response_export_values = ["properties.defaultHostname"]
}

output "frontend_origin" { value = "https://${azapi_resource.site.output.properties.defaultHostname}" }
