#!/usr/bin/env bash
# Build the app, apply the infrastructure, publish the static files.  Usage: infra/deploy.sh [terraform apply args]
# Old hashed assets are kept (open tabs may still load them); pass PRUNE=1 to delete files the new build no longer has.
# Runs as the snepling deployer role (profile "snepling"). Without args terraform shows the plan and asks to confirm.
set -euo pipefail
cd "$(dirname "$0")/.."
# The change chat pushes commits to origin/main: deploying from a checkout that lacks them would undo them on the site.
git fetch origin
if ! git merge-base --is-ancestor origin/main HEAD; then echo "behind origin/main: pull first" >&2; exit 1; fi
export AWS_PROFILE="${AWS_PROFILE:-snepling}" AWS_REGION=il-central-1
BUN="${BUN:-$HOME/tools/bun/node_modules/.bin/bun}"

"$BUN" install --frozen-lockfile
"$BUN" run build
terraform -chdir=infra init -input=false
terraform -chdir=infra apply -input=false "$@"

WEB="$(terraform -chdir=infra output -raw web_bucket)"
# Hashed asset files never change, so they can be cached for a year. Server code ships in the Lambda zip.
aws s3 sync .output/public "s3://${WEB}" ${PRUNE:+--delete} --cache-control "public,max-age=31536000,immutable" --only-show-errors
echo "site: $(terraform -chdir=infra output -raw site_url)"
