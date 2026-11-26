# snepling AWS bootstrap (one-time, by an account administrator)

Why: the development machine's role (`kehilot-deployer`) can only manage `kehilot-*` resources and cannot create IAM
roles. `snepling` gets its own limited deployer role, the same way Flow-Mapper did (`flows-deployer-role`).

**What the script creates** (all under the `/snepling/` IAM path, tagged `project=snepling`)
- `snepling-deployer-role`: what Terraform runs as. Limited to `snepling-*` DynamoDB tables, Lambda functions, S3 buckets,
  log groups, SSM parameters, alarms and budgets, plus Cognito, ACM and CloudFront (those cannot be name-scoped), and
  Route 53 changes in the one `snepling.meyodea.com` zone. It has **no rights to create or edit IAM roles or users**.
- `snepling-lambda-role`: the site's Lambda execution role, created here so the deployer can only pass it, not build roles.
  It can use `snepling-*` tables and `snepling-media-*` buckets and manage Cognito groups, nothing else.
- One extra statement in `kehilot-boundary` and `kehilot-deployer`: "may assume `snepling-deployer-role`". Nothing else
  of kehilot changes. (`kehilot`'s own `kehilot-permissions.json` is then one statement behind the live policy, as it
  already is for the flows statement.)

**Run**: open AWS CloudShell, upload the three files in this folder (`setup-snepling-aws.sh`, `snepling-deployer.json`,
`snepling-lambda.json`), then `bash setup-snepling-aws.sh`. Re-run with the hosted zone id of `snepling.meyodea.com`
once that zone exists: `bash setup-snepling-aws.sh Z0123456789ABC`.

**Then on the machine** add to `~/.aws/config`:

    [profile snepling]
    role_arn = arn:aws:iam::180521634103:role/snepling/snepling-deployer-role
    credential_source = Ec2InstanceMetadata
    region = il-central-1

and check with `AWS_PROFILE=snepling aws sts get-caller-identity`.

Region: `il-central-1` (same as kehilot). CloudFront certificates live in `us-east-1`.
