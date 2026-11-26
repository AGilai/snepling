#!/usr/bin/env bash
# One-time setup. Run by an account administrator in AWS CloudShell (any region; IAM is global).
# Needs: aws, jq, python3 (all present in CloudShell). Safe to re-run: items are kept, policies updated.
#
# Creates, all under the /snepling/ path:
#   snepling-deployer   policy  what Terraform may do on this machine, limited to snepling-* resources
#   snepling-lambda     policy  what the running site's Lambda may do (its own tables, media bucket, Cognito pool)
#   snepling-lambda-role role   the Lambda execution role. Created HERE so the deployer never needs IAM-write rights.
#   snepling-deployer-role role the machine assumes (profile "snepling"); trusted only by kehilot-deployer
# and adds ONE statement ("may assume snepling-deployer-role") to kehilot-boundary and kehilot-deployer,
# exactly as was done for flows-deployer-role. Nothing else of kehilot changes.
#
# Usage: bash setup-snepling-aws.sh [ZONE_ID_OF_snepling.meyodea.com]
#   The zone id is optional now; re-run with it once the zone exists so the deployer may write that zone's records.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ACCT="$(aws sts get-caller-identity --query Account --output text)"
ZONE_ID="${1:-NO_ZONE_YET}"
KEHILOT_DEPLOYER="arn:aws:iam::${ACCT}:role/kehilot/kehilot-deployer"
DEPLOYER_ROLE_ARN="arn:aws:iam::${ACCT}:role/snepling/snepling-deployer-role"
echo "Account ${ACCT}, zone ${ZONE_ID}"

aws iam get-role --role-name kehilot-deployer --query Role.Arn --output text >/dev/null  # fails early if the machine role is not as expected

render() { # file -> compact json without Sids (a managed policy may hold 6,144 characters)
  sed -e "s/ACCOUNT_ID/${ACCT}/g" -e "s/SNEPLING_ZONE_ID/${ZONE_ID}/g" "$1" \
    | python3 -c 'import json,sys; d=json.load(sys.stdin); [s.pop("Sid",None) for s in d["Statement"]]; print(json.dumps(d,separators=(",",":")))'
}

upsert_policy() { # name file
  local arn="arn:aws:iam::${ACCT}:policy/snepling/$1" doc; doc="$(render "$2")"
  if aws iam get-policy --policy-arn "$arn" >/dev/null 2>&1; then
    local n old
    n=$(aws iam list-policy-versions --policy-arn "$arn" --query 'length(Versions)' --output text)
    if [ "$n" -ge 5 ]; then
      old=$(aws iam list-policy-versions --policy-arn "$arn" --query 'Versions[?IsDefaultVersion==`false`]|sort_by(@,&CreateDate)[0].VersionId' --output text)
      aws iam delete-policy-version --policy-arn "$arn" --version-id "$old"
    fi
    aws iam create-policy-version --policy-arn "$arn" --policy-document "$doc" --set-as-default >/dev/null
    echo "updated policy $1"
  else
    aws iam create-policy --policy-name "$1" --path /snepling/ --policy-document "$doc" --tags Key=project,Value=snepling >/dev/null
    echo "created policy $1"
  fi
}

upsert_role() { # name trust-json policy-name
  if ! aws iam get-role --role-name "$1" >/dev/null 2>&1; then
    aws iam create-role --role-name "$1" --path /snepling/ --assume-role-policy-document "$2" \
      --max-session-duration 3600 --tags Key=project,Value=snepling >/dev/null
    echo "created role $1"
  else
    aws iam update-assume-role-policy --role-name "$1" --policy-document "$2"
  fi
  aws iam attach-role-policy --role-name "$1" --policy-arn "arn:aws:iam::${ACCT}:policy/snepling/$3"
}

upsert_policy snepling-deployer "$HERE/snepling-deployer.json"
upsert_policy snepling-lambda   "$HERE/snepling-lambda.json"

upsert_role snepling-lambda-role \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  snepling-lambda
upsert_role snepling-deployer-role \
  "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"AWS\":\"${KEHILOT_DEPLOYER}\"},\"Action\":\"sts:AssumeRole\"}]}" \
  snepling-deployer

# Let kehilot-deployer (the machine's role) assume snepling-deployer-role: one statement in its policy and boundary.
STMT='{"Sid":"AssumeSneplingDeployerRole","Effect":"Allow","Action":"sts:AssumeRole","Resource":"'"${DEPLOYER_ROLE_ARN}"'"}'
for P in kehilot-boundary kehilot-deployer; do
  ARN="arn:aws:iam::${ACCT}:policy/kehilot/${P}"
  V=$(aws iam get-policy --policy-arn "$ARN" --query Policy.DefaultVersionId --output text)
  aws iam get-policy-version --policy-arn "$ARN" --version-id "$V" --query PolicyVersion.Document --output json \
    | jq -c --argjson s "$STMT" '.Statement |= (map(select(.Sid != "AssumeSneplingDeployerRole")) + [$s])' > "/tmp/${P}.json"
  N=$(aws iam list-policy-versions --policy-arn "$ARN" --query 'length(Versions)' --output text)
  if [ "$N" -ge 5 ]; then
    OLD=$(aws iam list-policy-versions --policy-arn "$ARN" --query 'Versions[?IsDefaultVersion==`false`]|sort_by(@,&CreateDate)[0].VersionId' --output text)
    aws iam delete-policy-version --policy-arn "$ARN" --version-id "$OLD"
  fi
  aws iam create-policy-version --policy-arn "$ARN" --policy-document "file:///tmp/${P}.json" --set-as-default >/dev/null
  echo "updated ${P} (was ${V}): may now assume snepling-deployer-role"
done
echo
echo "done. On the machine, ~/.aws/config needs:"
echo "  [profile snepling]"
echo "  role_arn = ${DEPLOYER_ROLE_ARN}"
echo "  credential_source = Ec2InstanceMetadata"
echo "  region = il-central-1"
