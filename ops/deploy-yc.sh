#!/usr/bin/env bash
set -euo pipefail

: "${YC_CONTAINER_NAME:?Set YC_CONTAINER_NAME}"
: "${YC_IMAGE:?Set YC_IMAGE}"
: "${YC_SERVICE_ACCOUNT_ID:?Set YC_SERVICE_ACCOUNT_ID}"
: "${YC_LOCKBOX_SECRET_ID:?Set YC_LOCKBOX_SECRET_ID}"
: "${YC_LOCKBOX_VERSION_ID:?Set YC_LOCKBOX_VERSION_ID}"
: "${YANDEX_FOLDER_ID:?Set YANDEX_FOLDER_ID}"

revision=${REVISION:-}
if [[ -z "$revision" ]]; then
  image_ref=${YC_IMAGE##*/}
  case "$image_ref" in
    *@*) revision=${image_ref##*@} ;;
    *:latest) ;;
    *:*) revision=${image_ref##*:} ;;
  esac
fi
if [[ -z "$revision" ]]; then
  revision=$(git -C "$(dirname "${BASH_SOURCE[0]}")/.." rev-parse --verify --quiet --short HEAD 2>/dev/null || true)
fi
revision=${revision:-latest}

lockbox="id=${YC_LOCKBOX_SECRET_ID},version-id=${YC_LOCKBOX_VERSION_ID}"
environment="YANDEX_FOLDER_ID=${YANDEX_FOLDER_ID},GIGACHAT_SCOPE=${GIGACHAT_SCOPE:-GIGACHAT_API_PERS},REVISION=${revision}"

yc serverless container revision deploy \
  --container-name "$YC_CONTAINER_NAME" \
  --image "$YC_IMAGE" \
  --service-account-id "$YC_SERVICE_ACCOUNT_ID" \
  --execution-timeout 20s \
  --concurrency 16 \
  --memory 256MB \
  --environment "$environment" \
  --secret "environment-variable=YANDEX_API_KEY,${lockbox},key=YANDEX_API_KEY" \
  --secret "environment-variable=GIGACHAT_AUTH_KEY,${lockbox},key=GIGACHAT_AUTH_KEY"

yc serverless container allow-unauthenticated-invoke "$YC_CONTAINER_NAME"
yc serverless container get "$YC_CONTAINER_NAME"
