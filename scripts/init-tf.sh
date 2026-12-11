#!/usr/bin/env bash
set -euo pipefail
stack="${1:?stack required}"
cp infra/backend.gcs "infra/$stack/backend.tf"
terraform -chdir="infra/$stack" init -input=false -lockfile=readonly \
  -backend-config=bucket=multicloud-photo-gallery-989570825414-tfstate \
  -backend-config="prefix=$stack"
