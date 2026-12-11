#!/usr/bin/env bash
set -euo pipefail
repository=us-central1-docker.pkg.dev/multicloud-photo-gallery/gallery/api
source_bucket=gs://multicloud-photo-gallery-989570825414-sources
release="${1:?git commit SHA required}"

gcloud auth configure-docker us-central1-docker.pkg.dev --quiet
image="$repository:$release"
docker build --tag "$image" .
docker push "$image"
digest="$(docker image inspect "$image" --format '{{index .RepoDigests 0}}')"

temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
mkdir "$temp/source"
cp -r dist package.json package-lock.json "$temp/source/"
npm --prefix "$temp/source" pkg delete scripts
source_hash="$(cd "$temp/source" && find dist -type f -print0 | sort -z | xargs -0 sha256sum; cd "$temp/source" && sha256sum package.json package-lock.json)"
source_hash="$(printf '%s\n' "$source_hash" | sha256sum | cut -d' ' -f1)"
object="worker/$source_hash.zip"
uri="$source_bucket/$object"
if ! generation="$(gcloud storage objects describe "$uri" --format='value(generation)' 2>/dev/null)"; then
  (cd "$temp/source" && zip -qr "$temp/worker.zip" dist package.json package-lock.json)
  gcloud storage cp "$temp/worker.zip" "$uri" --if-generation-match=0
  generation="$(gcloud storage objects describe "$uri" --format='value(generation)')"
fi

: "${TF_VAR_frontend_origin:?Azure frontend origin required}"
jq -n --arg origin "$TF_VAR_frontend_origin" --arg image "$digest" --arg object "$object" \
  --argjson generation "$generation" --arg version "${HMAC_VERSION:-1}" \
  '{frontend_origin:$origin,container_image:$image,function_object:$object,function_generation:$generation,hmac_version:$version}' \
  > infra/google-app/release.auto.tfvars.json
