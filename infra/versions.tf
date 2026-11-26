terraform {
  required_version = ">= 1.11"
  required_providers {
    aws     = { source = "hashicorp/aws", version = "= 6.70.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.7" }
  }
  # State lives in a bucket created once by hand (see README). use_lockfile = S3 native locking.
  backend "s3" {
    bucket       = "snepling-tfstate-180521634103"
    key          = "prod/terraform.tfstate"
    region       = "il-central-1"
    use_lockfile = true
    encrypt      = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { project = "snepling" }
  }
}
