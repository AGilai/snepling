# snepling infrastructure (Terraform, il-central-1)

One flat stack: DynamoDB table, Cognito user pool, two private S3 buckets (web assets, user media), one Lambda
(the server-rendered app) behind an API Gateway HTTP API (Function URLs do not exist in il-central-1), and CloudFront in front. Expected cost at hobby scale: cents a month.

- `bootstrap/` – one-time IAM setup run by an account administrator (see its README).
- `deploy.sh` – builds the app, applies Terraform, syncs `.output/public` to the web bucket.
- State: `s3://snepling-tfstate-<account>/prod/terraform.tfstate` (bucket created once by hand, versioned).
- The Lambda role (`snepling-lambda-role`) is created by the bootstrap, not by Terraform.
- DynamoDB table and Cognito pool have deletion protection on; `terraform destroy` needs it switched off first.

First admin: sign up on the site, then
`aws cognito-idp admin-add-user-to-group --user-pool-id <id> --username <email> --group-name admin` (profile `snepling`).
Role changes show up after the user's next token refresh (at most an hour) or a fresh sign-in.
